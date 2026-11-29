import { useEffect, useState, type FormEvent } from "react";
import { createProviderProfile, deleteProviderProfile, editProviderProfile, getProviderProfiles, testProviderConnection } from "../api/client";
import { ActionMenu } from "./ActionMenu";
import { Icon } from "./Icon";
import type { AdapterTypeInfo, ConnectionTestResult, ParameterFieldInfo, ProfileProblem, ProfileView, ProviderStage } from "../types";

const STAGES: ProviderStage[] = ["reasoning", "voice", "alignment", "image", "video"];
const STAGE_LABELS: Record<ProviderStage, string> = { reasoning: "Reasoning", voice: "Voice", alignment: "Alignment", image: "Image", video: "Video" };

interface Props {
  password: string;
  /** An Administrator request was refused with 401: the page locks again. */
  onDenied: () => void;
  /** A profile was added, edited or deleted: the active-provider selectors must reload. */
  onChanged: () => void;
  /** Changes when the active provider of a stage was changed, so the list shows which provider is active. */
  refreshKey?: number;
}

/** An add form may start from a profile to duplicate (JOS-219): its parameters, not its key. */
type FormState = { kind: "add"; stage: ProviderStage; from?: ProfileView } | { kind: "edit"; profile: ProfileView };

function valueAt(source: Record<string, unknown>, path: string[]): unknown {
  return path.reduce<unknown>((current, key) => (current && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined), source);
}

function setAt(target: Record<string, unknown>, path: string[], value: unknown): void {
  let cursor = target;
  path.slice(0, -1).forEach((key) => {
    cursor[key] = cursor[key] ?? {};
    cursor = cursor[key] as Record<string, unknown>;
  });
  cursor[path[path.length - 1]!] = value;
}

/** A number field is sent as a number; a text field that accepts one (the voice speed) is a number when it reads as one. */
function coerce(field: ParameterFieldInfo, raw: string): unknown {
  const asNumber = Number(raw);
  if (field.kind === "number") return raw.trim() === "" || Number.isNaN(asNumber) ? raw : asNumber;
  if (field.acceptsNumber && raw.trim() !== "" && !Number.isNaN(asNumber)) return asNumber;
  return raw;
}

/** The host a connector's key is bound to; undefined when the base URL does not parse. */
function hostOf(baseUrl: unknown): string | undefined {
  try {
    return new URL(String(baseUrl)).host;
  } catch {
    return undefined;
  }
}

/** A field's form text: a JSON field shows its object formatted. */
function fieldText(field: ParameterFieldInfo, value: unknown): string {
  if (value === undefined) return "";
  // eslint-disable-next-line @typescript-eslint/no-base-to-string -- a non-JSON parameter value is a string or a number
  return field.kind === "json" ? JSON.stringify(value, null, 2) : String(value);
}

function keyText(profile: ProfileView): string {
  if (profile.keyStatus === "stored") return profile.keyHint ? `Key stored (…${profile.keyHint})` : "Key stored";
  return profile.keyStatus === "environment" ? "Key from the environment" : "Key missing";
}

/** test-provider-connection (JOS-220), design Decision 5 — the server sends the outcome and the page writes the sentence. */
function resultText(result: ConnectionTestResult, vendor: string): string {
  switch (result.outcome) {
    case "connected":
      return "Connected.";
    case "key-rejected":
      return `The key was rejected by ${vendor}.`;
    case "not-found":
      return "The model or voice was not found.";
    case "unreachable":
      return `${vendor} could not be reached.`;
    case "unexpected":
      return `Unexpected answer from ${vendor} (HTTP ${result.httpStatus ?? "unknown"}).`;
    case "no-key":
      return "This provider has no key.";
    case "no-check":
      return "This connector's requests define no connection check, so nothing was sent.";
  }
}

/**
 * manage-providers-from-admin (JOS-218), design Decision 10 — the profiles of every stage with their key status, and
 * the forms to add, edit and delete one. The key field is never pre-filled and an empty one keeps the current key; the
 * API never returns a key, so there is nothing to show but its status and its last four characters.
 */
export function ProviderProfilesSection({ password, onDenied, onChanged, refreshKey = 0 }: Props) {
  const [types, setTypes] = useState<AdapterTypeInfo[]>([]);
  const [profiles, setProfiles] = useState<ProfileView[] | undefined>(undefined);
  const [form, setForm] = useState<FormState | undefined>(undefined);
  const [confirming, setConfirming] = useState<string | undefined>(undefined);
  const [testing, setTesting] = useState<string | undefined>(undefined);
  const [chargeFor, setChargeFor] = useState<string | undefined>(undefined);
  const [testResults, setTestResults] = useState<Record<string, ConnectionTestResult>>({});
  const [notice, setNotice] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | undefined>(undefined);

  async function load() {
    try {
      const result = await getProviderProfiles(password);
      if (result.kind === "denied") onDenied();
      else {
        setTypes(result.types);
        setProfiles(result.profiles);
      }
    } catch {
      setError("Could not load the providers. Is the app running?");
    }
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads the profiles when the section opens or a provider changes
    void load();
    // The password and the lock callback do not change while the section is shown.
  }, [refreshKey]);

  async function handleDelete(profile: ProfileView) {
    setError(undefined);
    setNotice(undefined);
    setConfirming(undefined);
    try {
      const result = await deleteProviderProfile(password, profile.id);
      if (result.kind === "denied") return onDenied();
      if (result.kind === "active") return setError(`${profile.label} is the active ${STAGE_LABELS[result.stage].toLowerCase()} provider; choose another provider first.`);
      if (result.kind === "not-found") return setError(`${profile.label} no longer exists.`);
      setNotice(result.kind === "retired" ? `${profile.label} was retired: sessions are still bound to it, so it is no longer offered but keeps serving them.` : `${profile.label} was removed.`);
      onChanged();
      await load();
    } catch {
      setError(`${profile.label} could not be deleted. Is the app running?`);
    }
  }

  async function handleTest(profile: ProfileView, acceptCharge: boolean) {
    setError(undefined);
    setChargeFor(undefined);
    setTesting(profile.id);
    try {
      const outcome = await testProviderConnection(password, profile.id, acceptCharge);
      if (outcome.kind === "denied") return onDenied();
      if (outcome.kind === "not-found") return setError(`${profile.label} no longer exists.`);
      if (outcome.kind === "charge-not-accepted") return setError(`${profile.label} was not tested: the charge was not accepted.`);
      setTestResults((current) => ({ ...current, [profile.id]: outcome.result }));
    } catch {
      setError(`${profile.label} could not be tested. Is the app running?`);
    } finally {
      setTesting(undefined);
    }
  }

  const typeOf = (profile: ProfileView) => types.find((type) => type.id === profile.adapterType);
  const vendorOf = (profile: ProfileView) => typeOf(profile)?.label ?? profile.label;
  const chargedCheck = (profile: ProfileView) => typeOf(profile)?.connectionCheck.charged === true;
  const coversOf = (profile: ProfileView) => typeOf(profile)?.connectionCheck.covers ?? "";

  return (
    <section aria-label="Providers" className="admin-section">
      <h2>Providers</h2>
      <p>Each provider has its own parameters and API key. An API key is stored encrypted on this computer and is never shown again.</p>
      {profiles === undefined && !error && <p className="session-loading">Loading providers…</p>}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {profiles &&
        STAGES.map((stage) => {
          const stageProfiles = profiles.filter((profile) => profile.stage === stage && !profile.retired);
          return (
            <div role="group" aria-label={`${STAGE_LABELS[stage]} providers`} key={stage} className="stage-card">
              <div className="stage-card-head">
                <h3>{STAGE_LABELS[stage]}</h3>
                <button type="button" aria-label={`Add ${STAGE_LABELS[stage].toLowerCase()} provider`} onClick={() => setForm({ kind: "add", stage })}>
                  <Icon name="plus" />
                  Add
                </button>
              </div>
              {/* polish-scene-and-admin-ui, design Decision 13 — short visible labels; the accessible names are unchanged. */}
              <ul className="row-list">
                {stageProfiles.map((profile) => (
                  <li key={profile.id} aria-label={`${profile.label} provider`} className="row">
                    <div className="row-main">
                      <strong>{profile.label}</strong>
                      {profile.active && <span className="badge">Active</span>}
                      {typeOf(profile)?.label !== profile.label && <span className="badge badge-muted">{typeOf(profile)?.label ?? profile.adapterType}</span>}
                      <span className="field-hint">{keyText(profile)}</span>
                    </div>
                    <div className="row-actions">
                      <button type="button" aria-label={`Edit ${profile.label}`} onClick={() => setForm({ kind: "edit", profile })}>
                        Edit
                      </button>
                      {confirming === profile.id ? (
                        <>
                          <button type="button" aria-label={`Confirm delete ${profile.label}`} onClick={() => void handleDelete(profile)}>
                            Confirm delete
                          </button>
                          <button type="button" className="quiet" onClick={() => setConfirming(undefined)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <ActionMenu label={`More actions for ${profile.label}`}>
                          {profile.adapterType === "configured-video" && (
                            <button type="button" aria-label={`Duplicate ${profile.label}`} onClick={() => setForm({ kind: "add", stage, from: profile })}>
                              Duplicate
                            </button>
                          )}
                          {profile.keyStatus !== "missing" && (
                            <button
                              type="button"
                              aria-label={`Test connection ${profile.label}`}
                              disabled={testing === profile.id || (form?.kind === "edit" && form.profile.id === profile.id)}
                              onClick={() => (chargedCheck(profile) ? setChargeFor(profile.id) : void handleTest(profile, false))}
                            >
                              Test connection
                            </button>
                          )}
                          <button type="button" aria-label={`Delete ${profile.label}`} onClick={() => setConfirming(profile.id)}>
                            Delete
                          </button>
                        </ActionMenu>
                      )}
                    </div>
                    {!profile.usable && profile.problems.map((problem) => <div className="row-extra field-hint" key={problem.field + problem.message}>{problem.message}</div>)}
                    {chargeFor === profile.id && (
                      <div role="status" className="row-extra callout callout-warn">
                        <Icon name="failed" />
                        <div className="callout-body">
                          <p>{`This check is charged by ${vendorOf(profile)}. ${coversOf(profile)}`}</p>
                          <div className="form-actions">
                            <button type="button" aria-label={`Send charged test of ${profile.label}`} onClick={() => void handleTest(profile, true)}>
                              Send charged test
                            </button>
                            <button type="button" className="quiet" aria-label={`Cancel test of ${profile.label}`} onClick={() => setChargeFor(undefined)}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    {testResults[profile.id] && (
                      <p role="status" className="row-extra callout callout-info">
                        <span>{resultText(testResults[profile.id]!, vendorOf(profile))}</span> <span>{testResults[profile.id]!.covers}</span>
                      </p>
                    )}
                  </li>
                ))}
              </ul>
              {form && ((form.kind === "add" && form.stage === stage) || (form.kind === "edit" && form.profile.stage === stage)) && (
                <ProfileForm
                  key={form.kind === "edit" ? form.profile.id : `add-${form.from?.id ?? ""}`}
                  form={form}
                  stage={stage}
                  types={types.filter((type) => type.stage === stage)}
                  password={password}
                  onDenied={onDenied}
                  onCancel={() => setForm(undefined)}
                  onSaved={async (keyCleared) => {
                    const edited = form.kind === "edit" ? form.profile.label : undefined;
                    setForm(undefined);
                    setNotice(keyCleared && edited ? `The key of ${edited} was cleared because its host changed. Type the key for the new host.` : undefined);
                    onChanged();
                    await load();
                  }}
                />
              )}
            </div>
          );
        })}
    </section>
  );
}

interface FormProps {
  form: FormState;
  stage: ProviderStage;
  types: AdapterTypeInfo[];
  password: string;
  onDenied: () => void;
  onCancel: () => void;
  onSaved: (keyCleared: boolean) => Promise<void>;
}

function ProfileForm({ form, stage, types, password, onDenied, onCancel, onSaved }: FormProps) {
  const editing = form.kind === "edit" ? form.profile : undefined;
  const source = editing ?? (form.kind === "add" ? form.from : undefined);
  const [typeId, setTypeId] = useState<string>(source?.adapterType ?? types[0]?.id ?? "");
  const type = types.find((candidate) => candidate.id === typeId);
  const [label, setLabel] = useState(editing?.label ?? (source ? `${source.label} (copy)` : ""));
  const [values, setValues] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    for (const field of types.find((candidate) => candidate.id === (source?.adapterType ?? types[0]?.id))?.fields ?? []) {
      initial[field.path.join(".")] = fieldText(field, source ? valueAt(source.parameters, field.path) : undefined);
    }
    return initial;
  });
  const [apiKey, setApiKey] = useState("");
  // configurable-video-connector (JOS-219), Decisions 5 and 6 — a key stays on its host: a duplicate may reuse it there,
  // and an edit that moves a connector to another host clears it.
  const duplicated = form.kind === "add" && form.from?.keyStatus === "stored" ? form.from : undefined;
  const [reuseKey, setReuseKey] = useState(duplicated !== undefined);
  const hostChanged = editing?.adapterType === "configured-video" && editing.keyStatus === "stored" && !apiKey && hostOf(values.baseUrl) !== hostOf(editing.parameters.baseUrl);
  const [problems, setProblems] = useState<ProfileProblem[]>([]);
  const [saving, setSaving] = useState(false);
  const title = editing ? `Edit ${STAGE_LABELS[stage].toLowerCase()} provider ${editing.label}` : `Add ${STAGE_LABELS[stage].toLowerCase()} provider`;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (saving || !type) return;
    const parameters: Record<string, unknown> = {};
    for (const field of type.fields) {
      const raw = values[field.path.join(".")] ?? "";
      // An empty optional field is left out, so clearing the price makes the profile unpriced again.
      if (!field.required && raw.trim() === "") continue;
      if (field.kind === "json") {
        try {
          setAt(parameters, field.path, JSON.parse(raw));
        } catch {
          return setProblems([{ field: field.path.join("."), message: `${field.label} is not valid JSON` }]);
        }
      } else setAt(parameters, field.path, coerce(field, raw));
    }
    setSaving(true);
    setProblems([]);
    try {
      const input = { label, parameters, ...(apiKey ? { apiKey } : duplicated && reuseKey ? { copyKeyFrom: duplicated.id } : {}) };
      const result = editing ? await editProviderProfile(password, editing.id, input) : await createProviderProfile(password, { ...input, stage, adapterType: type.id });
      if (result.kind === "denied") onDenied();
      else if (result.kind === "invalid") setProblems(result.problems);
      else if (result.kind === "not-found") setProblems([{ field: "", message: "This provider no longer exists." }]);
      else await onSaved(result.kind === "ok" && result.keyCleared === true);
    } catch {
      setProblems([{ field: "", message: "The provider could not be saved. Is the app running?" }]);
    } finally {
      setSaving(false);
    }
  }

  return (
    // eslint-disable-next-line @typescript-eslint/no-misused-promises -- handleSubmit catches its own failure
    <form aria-label={title} onSubmit={handleSubmit} className="card">
      <h4>{title}</h4>
      {!editing && types.length > 1 && (
        <div className="field">
          <label htmlFor={`type-${stage}`}>Provider type</label>
          <select id={`type-${stage}`} value={typeId} onChange={(event) => setTypeId(event.target.value)}>
            {types.map((candidate) => (
              <option key={candidate.id} value={candidate.id}>
                {candidate.label}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="field">
        <label htmlFor={`name-${stage}`}>Name</label>
        <input id={`name-${stage}`} type="text" value={label} onChange={(event) => setLabel(event.target.value)} />
      </div>
      {type?.fields.map((field) => {
        const id = `field-${stage}-${field.path.join("-")}`;
        return (
          <div className="field" key={id}>
            <label htmlFor={id}>{field.label}</label>
            {field.kind === "json" ? (
              <textarea id={id} rows={16} spellCheck={false} value={values[field.path.join(".")] ?? ""} onChange={(event) => setValues({ ...values, [field.path.join(".")]: event.target.value })} />
            ) : (
              <input id={id} type="text" value={values[field.path.join(".")] ?? ""} onChange={(event) => setValues({ ...values, [field.path.join(".")]: event.target.value })} />
            )}
            {field.help && <small>{field.help}</small>}
          </div>
        );
      })}
      <div className="field">
        <label htmlFor={`key-${stage}`}>API key</label>
        <input id={`key-${stage}`} type="password" autoComplete="off" value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
        {editing && <small>Leave empty to keep the current key.</small>}
        {hostChanged && <small role="status">Saving with a new host clears the stored key: type the key for the new host.</small>}
      </div>
      {duplicated && (
        <div className="field">
          <label>
            <input type="checkbox" checked={reuseKey} onChange={(event) => setReuseKey(event.target.checked)} />{" "}
            {`Reuse the key of ${duplicated.label}${duplicated.keyHint ? ` (…${duplicated.keyHint})` : ""}`}
          </label>
          <small>Only while the host stays the same; a key typed above is used instead.</small>
        </div>
      )}
      {problems.length > 0 && (
        <div role="alert" className="form-error">
          {problems.map((problem) => (
            <div key={problem.field + problem.message}>{problem.message}</div>
          ))}
        </div>
      )}
      <div className="form-actions">
        <button type="submit" className="primary" disabled={saving}>
          Save
        </button>
        <button type="button" className="quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
