import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import {
  batchRef,
  conditions,
  categories,
  priorities,
  label,
  type Pickup,
  type Item,
  type Need,
  type Place,
  type Inspection,
  type Discrepancy,
} from "../../shared/model";
import { useApp, api, Failure } from "./api";
type Values = Record<string, string>;
type Options = readonly (string | readonly [string, string])[];
type Props = {
  name: string;
  title: string;
  type?: string;
  value?: string | number;
  options?: Options;
  min?: number;
  max?: number;
  optional?: boolean;
  onChange?: (v: string) => void;
};
export function Field({
  name,
  title,
  type = "text",
  value,
  options,
  min,
  max,
  optional,
  onChange,
}: Props) {
  const [selection, setSelection] = useState(value);
  const choice =
    selection === undefined
      ? options?.[0]
      : options?.find((o) => typeof o !== "string" && o[0] === selection);
  const props = { name, required: !optional, defaultValue: value };
  return (
    <label>
      {title}
      {optional && <span className="muted font-normal"> (optional)</span>}
      {options ? (
        <select
          {...props}
          onChange={(e) => {
            setSelection(e.target.value);
            onChange?.(e.target.value);
          }}
        >
          {options.map((o) =>
            typeof o === "string" ? (
              <option key={o}>{o}</option>
            ) : (
              <option key={o[0]} value={o[0]}>
                {o[1]}
              </option>
            ),
          )}
        </select>
      ) : type === "textarea" ? (
        <textarea {...props} maxLength={1500} />
      ) : (
        <input
          {...props}
          type={type}
          min={min}
          max={max}
          minLength={name === "password" ? 12 : undefined}
          autoComplete={
            type === "password"
              ? name === "current"
                ? "current-password"
                : "new-password"
              : undefined
          }
          maxLength={name === "code" ? 6 : type === "password" ? 128 : 160}
          step={["latitude", "longitude"].includes(name) ? "any" : undefined}
          pattern={name === "code" ? "[0-9]{6}" : undefined}
        />
      )}
      {choice && typeof choice !== "string" && choice[1].length > 24 && (
        <small>{choice[1]}</small>
      )}
    </label>
  );
}
export function Form({
  path,
  children,
  build,
  submit = "Save",
  question,
}: {
  path: string;
  children: ReactNode;
  build?: (v: Values) => unknown;
  submit?: string;
  question?: string;
}) {
  const { send, busy } = useApp();
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const values = Object.fromEntries(
          new FormData(e.currentTarget),
        ) as Values;
        send(path, build ? build(values) : values, question);
      }}
    >
      {children}
      <button className="primary" disabled={busy}>
        {busy ? "Saving…" : submit}
      </button>
    </form>
  );
}
const choices = (places: Place[]) =>
  places
    .filter((p) => p.active)
    .map((p) => [p.id, p.name + " · " + p.city] as const);
export function PlaceForm({
  point,
  record: r,
}: {
  point: boolean;
  record?: Place;
}) {
  return (
    <Form
      path={(point ? "collection-points" : "shelters") + (r ? "/" + r.id : "")}
      build={(v) => ({
        ...v,
        version: r?.version,
        active: v.active === "Active",
        publicDrop: point ? v.publicDrop !== "Private" : undefined,
        latitude: v.latitude ? Number(v.latitude) : undefined,
        longitude: v.longitude ? Number(v.longitude) : undefined,
      })}
      question={r ? "Save changes to this location?" : undefined}
    >
      <Field name="name" title="Name" value={r?.name} />
      <Field name="address" title="Full address" value={r?.address} />
      <div className="pair">
        <Field name="city" title="City" value={r?.city} />
        {point && (
          <Field name="postalCode" title="Postal code" value={r?.postalCode} />
        )}
      </div>
      <div className="pair">
        <Field
          name="contactPerson"
          title="Contact person"
          value={r?.contactPerson}
        />
        <Field name="contact" title="Phone or email" value={r?.contact} />
      </div>
      {point && (
        <Field
          name="publicDrop"
          title="Public drop-offs"
          options={["Private", "Publish address and accept drop-offs"]}
          value={
            r?.publicDrop ? "Publish address and accept drop-offs" : "Private"
          }
        />
      )}
      {point && <Field name="hours" title="Operating hours" value={r?.hours} />}
      <div className="pair">
        <Field
          name="latitude"
          title="Latitude"
          type="number"
          min={-90}
          max={90}
          optional
          value={r?.latitude}
        />
        <Field
          name="longitude"
          title="Longitude"
          type="number"
          min={-180}
          max={180}
          optional
          value={r?.longitude}
        />
      </div>
      <Field
        name="active"
        title="Status"
        options={["Active", "Inactive"]}
        value={r?.active === false ? "Inactive" : "Active"}
      />
    </Form>
  );
}
function Account() {
  const { data } = useApp();
  const [role, setRole] = useState("Volunteer");
  const options = choices(data.shelters);
  return (
    <Form path="users" submit="Create account">
      <Field
        name="role"
        title="Role"
        options={["Volunteer", "Shelter"]}
        onChange={setRole}
      />
      {role === "Shelter" && (
        <Field
          name="shelterId"
          title={
            options.length ? "Shelter" : "Register an active shelter first"
          }
          options={options}
        />
      )}
      <Field name="name" title="Full name" />
      <Field name="email" title="Email" type="email" />
      <Field
        name="password"
        title="Initial password · 12 characters minimum"
        type="password"
      />
    </Form>
  );
}
function Supply({
  pointId,
  prefix,
  item,
  collect,
}: {
  prefix: string;
  item?: Item;
  collect: boolean;
  pointId?: string;
}) {
  const { data } = useApp();
  const [category, setCategory] = useState<string>(
    item?.category ?? categories[0],
  );
  return (
    <>
      <Field
        name={prefix + "category"}
        title="Category"
        options={categories}
        value={category}
        onChange={setCategory}
      />
      {category === "Other" && (
        <Field
          name={prefix + "supply"}
          title="Supply name"
          value={item?.supply}
        />
      )}
      <div className="pair">
        <Field
          name={prefix + "quantity"}
          title={collect ? "Actual quantity" : "Quantity"}
          type="number"
          min={1}
          max={1000000}
          value={item?.quantity}
        />
        <Field
          name={prefix + "size"}
          title="Size"
          optional
          value={item?.size}
        />
      </div>
      {collect && (
        <>
          <Field
            name={prefix + "condition"}
            title="Condition"
            value="Good"
            options={conditions}
          />
          <Field
            name={prefix + "pointId"}
            title="Receiving point"
            options={choices(
              data["collection-points"].filter(
                (p) => !pointId || p.id === pointId,
              ),
            )}
          />
          <Field name={prefix + "notes"} title="Collection notes" optional />
        </>
      )}
    </>
  );
}
function supply(v: Values, p = "") {
  return {
    category: v[p + "category"],
    quantity: Number(v[p + "quantity"]),
    size: v[p + "size"],
    supply: v[p + "supply"],
  };
}
export function PickupForm({
  pickup,
  edit,
}: {
  pickup?: Pickup;
  edit?: Pickup;
}) {
  const scheduled = edit && new Date(edit.pickupAt);
  const localTime =
    scheduled &&
    new Date(scheduled.valueOf() - scheduled.getTimezoneOffset() * 60000)
      .toISOString()
      .slice(0, 16);
  const [lines, setLines] = useState<{ item?: Item; i: number }[]>(
    () => (pickup ?? edit)?.items.map((item, i) => ({ item, i })) ?? [{ i: 0 }],
  );
  const { data } = useApp();
  if (pickup && !choices(data["collection-points"]).length)
    return <p>Ask the coordinator to activate a receiving point.</p>;
  return (
    <Form
      path={
        pickup
          ? pickup.receipt
            ? "receipts/" + pickup.id + "/receive"
            : "pickups/" + pickup.id + "/collect"
          : edit
            ? "pickups/" + edit.id + "/edit"
            : "pickups"
      }
      submit={
        pickup
          ? pickup.receipt
            ? "Record receipt"
            : "Record collection"
          : edit
            ? "Save donation"
            : "Register donation"
      }
      build={(v) => {
        const items = lines.map(({ i }) => ({
          ...supply(v, i + "-"),
          condition: v[i + "-condition"],
          pointId: v[i + "-pointId"],
          notes: v[i + "-notes"],
        }));
        return pickup
          ? { lines: items }
          : {
              version: edit?.version,
              donor: v.donor,
              area: v.area,
              city: v.city,
              address: v.address,
              contact: v.contact,
              pickupAt: new Date(v.pickupAt).toISOString(),
              notes: v.notes,
              items,
            };
      }}
    >
      {!pickup && (
        <>
          <Field
            name="donor"
            title="Donor name or reference"
            value={edit?.donor}
          />
          <Field name="contact" title="Phone or email" value={edit?.contact} />
          <div className="pair">
            <Field
              name="area"
              title="Public area or locality"
              value={edit?.area}
            />
            <Field name="city" title="Public city" value={edit?.city} />
          </div>
          <Field
            name="address"
            title="Pickup address · private"
            value={edit?.address}
          />
          <Field
            name="pickupAt"
            title="Preferred pickup"
            value={localTime}
            type="datetime-local"
          />
          <Field
            name="notes"
            title="Instructions"
            value={edit?.notes}
            optional
          />
        </>
      )}
      {lines.map(({ i, item }, index) => (
        <fieldset className="stack" key={i}>
          <div className="flex items-center justify-between">
            <b>Item {index + 1}</b>
            {lines.length > 1 && (
              <button
                type="button"
                className="icon"
                aria-label="Remove item"
                onClick={() => setLines(lines.filter((l) => l.i !== i))}
              >
                <X />
              </button>
            )}
          </div>
          <Supply
            prefix={i + "-"}
            item={item}
            collect={!!pickup}
            pointId={pickup?.pointId}
          />
        </fieldset>
      ))}
      {lines.length < 20 && (
        <button
          type="button"
          onClick={() => setLines([...lines, { i: lines.at(-1)!.i + 1 }])}
        >
          <Plus />
          Add item
        </button>
      )}
    </Form>
  );
}
export function Inspect({ pickup: p }: { pickup: Pickup }) {
  const { busy, send } = useApp();
  const [rows, setRows] = useState<Inspection[]>(() =>
    p.lines!.map((l) => ({
      quantity: l.quantity,
      counts: {
        New: 0,
        Good: 0,
        "Needs cleaning": 0,
        Damaged: 0,
        [l.condition]: l.quantity,
      },
    })),
  );
  function change(index: number, patch: Partial<Inspection>) {
    setRows((old) => old.map((l, j) => (index === j ? { ...l, ...patch } : l)));
  }
  const total = (r: Inspection) =>
    conditions.reduce((sum, c) => sum + r.counts[c], 0);
  const valid = rows.every(
    (r, i) =>
      Number.isInteger(r.quantity) &&
      r.quantity >= 0 &&
      total(r) === r.quantity &&
      Object.values(r.counts).every((n) => n >= 0 && Number.isInteger(n)) &&
      (r.quantity === p.lines![i].quantity || r.reason?.trim()),
  );
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (valid)
          send(
            (p.receipt ? "receipts/" : "pickups/") + p.id + "/inspect",
            { inspection: rows },
            "Post the inspected quantities to inventory?",
          );
      }}
    >
      {rows.map((r, i) => {
        const original = p.lines![i];
        return (
          <fieldset className="stack" key={i}>
            <legend>
              {label(original)} · {original.quantity} collected ·{" "}
              {original.condition}
            </legend>
            <div className="pair">
              {conditions.map((c) => (
                <label key={c}>
                  {c}
                  <input
                    name={i + "-" + c}
                    type="number"
                    min="0"
                    max="1000000"
                    required
                    value={Number.isNaN(r.counts[c]) ? "" : r.counts[c]}
                    onChange={(e) =>
                      change(i, {
                        counts: { ...r.counts, [c]: e.target.valueAsNumber },
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <details>
              <summary>Correct physical count</summary>
              <label>
                Physical quantity
                <input
                  type="number"
                  min="0"
                  max="1000000"
                  required
                  value={Number.isNaN(r.quantity) ? "" : r.quantity}
                  onChange={(e) =>
                    change(i, {
                      quantity: e.target.valueAsNumber,
                      reason: undefined,
                    })
                  }
                />
              </label>
              {r.quantity !== original.quantity && (
                <label>
                  Correction reason
                  <input
                    required
                    maxLength={160}
                    value={r.reason ?? ""}
                    onChange={(e) =>
                      change(i, { reason: e.target.value || undefined })
                    }
                  />
                </label>
              )}
            </details>
            <p aria-live="polite">
              {Number.isFinite(total(r) + r.quantity)
                ? total(r) +
                  " classified · " +
                  (r.quantity - total(r)) +
                  " unclassified out of " +
                  r.quantity
                : "Complete each quantity."}
            </p>
          </fieldset>
        );
      })}
      <p>
        New and good items become available. Items needing cleaning enter
        quarantine. Damaged items are rejected.
      </p>
      <button className="primary" disabled={!valid || busy}>
        Approve inspection
      </button>
    </form>
  );
}
export function Resolve({ issue }: { issue: Discrepancy }) {
  const balance = issue.remaining ?? issue.quantity;
  const [quantities, set] = useState({
    returned: balance,
    lost: 0,
    damaged: 0,
    redeliver: 0,
  });
  const total = Object.values(quantities).reduce((a, b) => a + b, 0);
  const { send, busy, data } = useApp();
  const delivery = data.deliveries.find((d) => d.id === issue.deliveryId);
  const parts =
    data.allocations.find((a) => a.id === delivery?.allocationId)?.parts ?? [];
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget),
          reason = fields.get("reason");
        const identified =
          parts.length > 1
            ? parts.map(({ id }, i) => ({
                id,
                returned: Number(fields.get("return" + i)),
                lost: Number(fields.get("loss" + i)),
                damaged: Number(fields.get("damage" + i)),
              }))
            : undefined;
        send(
          "discrepancies/" + issue.id + "/resolve",
          { version: issue.version, quantities, reason, identified },
          "Record this investigation and update inventory?",
        );
      }}
    >
      <p>
        {balance} unresolved. Returns enter quarantine. Subsequent delivery
        requires a fresh recipient code.
      </p>
      <div className="pair">
        {(Object.keys(quantities) as (keyof typeof quantities)[]).map((k) => (
          <label key={k}>
            {
              {
                returned: "Physically returned",
                lost: "Lost",
                damaged: "Damaged",
                redeliver: "Subsequent receipt",
              }[k]
            }
            <input
              required
              type="number"
              min="0"
              max={balance}
              value={Number.isNaN(quantities[k]) ? "" : quantities[k]}
              onChange={(e) =>
                set({ ...quantities, [k]: e.target.valueAsNumber })
              }
            />
          </label>
        ))}
      </div>
      <p aria-live="polite">
        {Number.isFinite(total)
          ? balance - total + " left to investigate"
          : "Complete each quantity"}
      </p>
      {parts.length > 1 && (
        <>
          <p>
            Identify each exception by its physical batch label. Totals must
            match the counts above. Leave unverified quantities under
            investigation.
          </p>
          {parts.map((p, i) => (
            <fieldset key={p.id}>
              <legend>
                {batchRef(p.id)} · {p.quantity - (p.writtenOff ?? 0)} units
              </legend>
              <div className="pair">
                {[
                  ["return", "Return"],
                  ["loss", "Loss"],
                  ["damage", "Damage"],
                ].map(([k, title]) => (
                  <Field
                    key={k}
                    title={title + " · " + batchRef(p.id)}
                    type="number"
                    min={0}
                    max={p.quantity}
                    value={0}
                    name={k + i}
                  />
                ))}
              </div>
            </fieldset>
          ))}
        </>
      )}
      <Field name="reason" title="Reason" />
      <button
        className="primary"
        disabled={busy || !(total > 0 && total <= balance)}
      >
        Save
      </button>
    </form>
  );
}
function RequestForm() {
  const [lines, setLines] = useState([0]);
  return (
    <Form
      path="requests"
      submit="Submit request"
      build={(v) => ({
        lines: lines.map((i) => ({
          ...supply(v, i + "-"),
          priority: v.priority,
          due: new Date(v.due).toISOString(),
          notes: v.notes,
        })),
      })}
    >
      {lines.map((i, index) => (
        <fieldset className="stack" key={i}>
          <b>Supply {index + 1}</b>
          <Supply prefix={i + "-"} collect={false} />
          {lines.length > 1 && (
            <button
              type="button"
              onClick={() => setLines(lines.filter((l) => l !== i))}
            >
              Remove item
            </button>
          )}
        </fieldset>
      ))}
      {lines.length < 20 && (
        <button
          type="button"
          onClick={() => setLines([...lines, lines.at(-1)! + 1])}
        >
          <Plus />
          Add item
        </button>
      )}
      <p>Each supply is reviewed and tracked separately.</p>
      <Field
        name="priority"
        title="Priority"
        options={priorities}
        value="Normal"
      />
      <Field name="due" title="Required by" type="datetime-local" />
      <Field name="notes" title="Notes" optional type="textarea" />
    </Form>
  );
}
export function Change({
  request: r,
  cancel = false,
}: {
  request: Need;
  cancel?: boolean;
}) {
  const { send, busy } = useApp();
  const [preview, setPreview] = useState<{
    quantity: number;
    release: number;
    deliveries: number;
    approval: boolean;
    additionalShortage: number;
    affected: { id: string; quantity: number; deliveryId?: string }[];
    version: number;
    reason: string;
  }>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(false);
  const path = "requests/" + r.id + "/";
  if (preview)
    return (
      <div className="stack">
        <p>
          Change from {r.quantity} to {preview.quantity} units.{" "}
          {preview.release} reserved units will be released and{" "}
          {preview.deliveries} delivery tasks cancelled. Additional shortage{" "}
          {preview.additionalShortage}. {preview.affected.length} affected
          reservations.
          {preview.approval
            ? "Coordinator approval is required."
            : "This takes effect immediately."}
        </p>
        <button
          className="primary"
          disabled={busy}
          onClick={() =>
            send(
              path + (cancel ? "cancel" : "change"),
              {
                version: preview.version,
                reason: preview.reason,
                quantity: preview.quantity,
              },
              "Confirm this requirement change?",
            )
          }
        >
          Confirm change
        </button>
      </div>
    );
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault();
        const fields = new FormData(e.currentTarget);
        const input = {
          version: r.version,
          quantity: Number(fields.get("quantity")),
          reason: String(fields.get("reason")),
        };
        setLoading(true);
        try {
          setPreview({
            ...input,
            ...(await api<{
              release: number;
              deliveries: number;
              approval: boolean;
              additionalShortage: number;
              affected: { id: string; quantity: number; deliveryId?: string }[];
              version: number;
            }>(path + "preview", input)),
          });
        } catch (err) {
          setError(err as Error);
        } finally {
          setLoading(false);
        }
      }}
    >
      {error && <Failure error={error} />}
      {!cancel && (
        <Field
          name="quantity"
          title="New quantity"
          type="number"
          min={Math.max(r.delivered, 1)}
          value={r.quantity}
        />
      )}
      <Field name="reason" title="Reason" />
      <button disabled={loading}>Preview change</button>
    </form>
  );
}
const actions: Record<string, [string, ReactNode]> = {
  users: ["New account", <Account />],
  shelters: ["Add shelter", <PlaceForm point={false} />],
  "collection-points": ["Add collection point", <PlaceForm point />],
  pickups: ["New donation", <PickupForm />],
  requests: ["New request", <RequestForm />],
};
export function Create({ page }: { page: string }) {
  const { user, open } = useApp();
  const a = actions[page];
  if (user.demo && page === "users") return null;
  if (!a || user.role !== (page === "requests" ? "Shelter" : "Coordinator"))
    return null;
  return (
    <button className="primary" onClick={() => open(...a)}>
      <Plus />
      {a[0]}
    </button>
  );
}
