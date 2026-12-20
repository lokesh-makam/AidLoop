import { Link } from "react-router-dom";
import {
  unallocated,
  receiptLimit,
  activeNeed,
  type Pickup,
  type Delivery,
  type Need,
} from "../../shared/model";
import { useApp } from "./api";
import { Change, Form, Field, Inspect, PickupForm } from "./Forms";
import { item } from "./format";
export function TaskActions({ task: t }: { task: Pickup | Delivery }) {
  const { open, send, user, busy, data } = useApp();
  const pickup = "items" in t;
  const path = (pickup ? "pickups/" : "deliveries/") + t.id + "/";
  const button = (title: string, action: string, confirm = false) => (
    <button
      className={confirm ? "" : "primary"}
      disabled={busy}
      onClick={() => send(path + action, {}, confirm ? title + "?" : undefined)}
    >
      {title}
    </button>
  );
  const admin = user.role === "Coordinator";
  const volunteer = user.role === "Volunteer";
  const mine = user.id === t.volunteerId;
  const noPoint = pickup && !data["collection-points"].some((p) => p.active);
  return (
    <>
      {admin && pickup && !t.offerId && t.status === "OPEN" && (
        <button onClick={() => open("Edit donation", <PickupForm edit={t} />)}>
          Edit donation
        </button>
      )}
      {t.status === "OPEN" &&
        volunteer &&
        button(pickup ? "Claim pickup" : "Claim delivery", "claim")}
      {t.status === "CLAIMED" &&
        mine &&
        (t.expires && t.expires <= Date.now() ? (
          <p>Claim expired. Refresh before collecting.</p>
        ) : noPoint ? (
          <div className="stack blocked">
            <b>Wait to collect these supplies</b>
            <p>
              No receiving point is active.{" "}
              {t.pointRequestedAt
                ? "Coordinator notified. Collection will become available here when a point opens."
                : "Notify the coordinator before setting out."}
            </p>
            {!t.pointRequestedAt && (
              <button
                className="primary"
                disabled={busy}
                onClick={() =>
                  send(path + "request-point", { version: t.version })
                }
              >
                Notify coordinator
              </button>
            )}
          </div>
        ) : pickup ? (
          <button
            className="primary"
            onClick={() => open("Record collection", <PickupForm pickup={t} />)}
          >
            Record collection
          </button>
        ) : (
          button("Collect supplies", "collect")
        ))}
      {t.status === "CLAIMED" &&
        (admin || mine) &&
        button("Release assignment", "release", true)}
      {admin &&
        !pickup &&
        [
          "COLLECTED",
          "OUT_FOR_DELIVERY",
          "AWAITING_CONFIRMATION",
          "DISCREPANCY_PENDING",
        ].includes(t.status) && <Handoff delivery={t} />}
      {admin &&
        ["CLAIMED", "OPEN"].includes(t.status) &&
        button(pickup ? "Cancel pickup" : "Cancel delivery", "cancel", true)}
      {pickup &&
        t.status === "COLLECTED" &&
        (mine || admin) &&
        button("Submit for inspection", "submit")}
      {pickup && t.status === "INSPECTION_PENDING" && admin && (
        <button
          className="primary"
          onClick={() => open("Review condition", <Inspect pickup={t} />)}
        >
          Inspect items
        </button>
      )}
      {!pickup &&
        mine &&
        t.status === "COLLECTED" &&
        button("Dispatch", "dispatch")}
      {!pickup &&
        mine &&
        t.status === "OUT_FOR_DELIVERY" &&
        button("Request confirmation", "request-confirmation")}
      {!pickup &&
        t.status === "AWAITING_CONFIRMATION" &&
        user.role === "Shelter" && (
          <button
            className="primary"
            onClick={() =>
              open(
                "Verify receipt",
                <Form
                  path={path + "generate-code"}
                  submit="Generate code"
                  build={(v) => ({ received: Number(v.received) })}
                >
                  <p>
                    Expected {item(t)}. Maximum cumulative receipt now{" "}
                    {receiptLimit(t)}. Enter the total received so far. A lower
                    count opens a discrepancy after confirmation.
                  </p>
                  <Field
                    name="received"
                    title="Received quantity"
                    type="number"
                    min={t.received}
                    max={receiptLimit(t)}
                  />
                </Form>,
              )
            }
          >
            Verify receipt
          </button>
        )}
      {!pickup && mine && t.status === "AWAITING_CONFIRMATION" && (
        <button
          className="primary"
          onClick={() =>
            open(
              "Confirm delivery",
              <Form path={path + "confirm"} submit="Confirm delivery">
                <Field name="code" title="Six-digit code" />
              </Form>,
            )
          }
        >
          Enter code
        </button>
      )}
    </>
  );
}
function Handoff({ delivery: d }: { delivery: Delivery }) {
  const { open, data } = useApp();
  const options = data.users
    .filter(
      (u) =>
        u.role === "Volunteer" &&
        (!u.approval || u.approval === "APPROVED") &&
        u.active &&
        u.id !== d.volunteerId,
    )
    .map((u) => [u.id, u.name] as const);
  if (!options.length)
    return <p>Activate another volunteer to transfer custody.</p>;
  return (
    <button
      onClick={() =>
        open(
          "Transfer custody",
          <Form
            path={"deliveries/" + d.id + "/handoff"}
            question="Confirm physical transfer? Any current code will be invalidated."
          >
            <Field
              name="volunteerId"
              title="Receiving volunteer"
              options={options}
            />
            <Field name="reason" title="Handoff details" />
          </Form>,
        )
      }
    >
      Transfer custody
    </button>
  );
}
export function RequestActions({ r }: { r: Need }) {
  const { user, open, send, busy } = useApp();
  const path = "requests/" + r.id + "/";
  if (
    user.role === "Shelter" &&
    !r.change &&
    (activeNeed(r) || r.status === "PENDING")
  )
    return (
      <>
        <button
          onClick={() => open("Change requirement", <Change request={r} />)}
        >
          Change quantity
        </button>
        {!r.delivered && (
          <button
            onClick={() =>
              open("Cancel request", <Change request={r} cancel />)
            }
          >
            Cancel request
          </button>
        )}
      </>
    );
  if (user.role !== "Coordinator") return null;
  if (r.change)
    return (
      <>
        <button
          disabled={busy}
          className="primary"
          onClick={() =>
            send(
              path + "accept-change",
              { version: r.version },
              r.change!.quantity > r.quantity
                ? "Approve the additional requirement?"
                : "Apply change and release excess reservations? Affected deliveries will be cancelled.",
            )
          }
        >
          Approve change
        </button>
        <button
          disabled={busy}
          onClick={() =>
            send(
              path + "decline-change",
              { version: r.version },
              "Decline change?",
            )
          }
        >
          Decline
        </button>
      </>
    );
  return r.status === "PENDING" ? (
    <>
      <button
        disabled={busy}
        className="primary"
        onClick={() => send(path + "approve", { version: r.version })}
      >
        Approve request
      </button>
      <button
        disabled={busy}
        onClick={() =>
          send(path + "reject", { version: r.version }, "Reject this request?")
        }
      >
        Reject
      </button>
    </>
  ) : activeNeed(r) && unallocated(r) > 0 ? (
    <Link className="button" to="/recommendations">
      Review recommendations
    </Link>
  ) : null;
}
