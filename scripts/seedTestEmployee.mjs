// Seeds a test employee (with an auth login), an effective-dated schedule,
// a fortnight of time entries, a holiday, an intentional missing day + core
// breach, and a pending flexi booking — all managed by the given manager.
//
// Run:  SB_URL=... SB_KEY=<service_role> MANAGER_ID=<uuid> node scripts/seedTestEmployee.mjs
//
// Idempotent-ish: re-running creates a fresh auth user each time; delete the
// prior test employee first if you re-run.

const URL = process.env.SB_URL;
const KEY = process.env.SB_KEY;
const MANAGER_ID = process.env.MANAGER_ID;
if (!URL || !KEY || !MANAGER_ID) {
  console.error("Set SB_URL, SB_KEY, MANAGER_ID");
  process.exit(1);
}

const EMAIL = "test.employee@example.co.uk";
const PASSWORD = "TestFlexi!2026";

const h = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function rest(path, method, body, extraHeaders = {}) {
  const res = await fetch(`${URL}${path}`, {
    method,
    headers: { ...h, ...extraHeaders },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status}: ${text}`);
  return text ? JSON.parse(text) : null;
}

// A normal 7.4h day (London 09:00–16:24 = 08:00–15:24 UTC in BST).
const normal = (d) => ({ clock_in_at: `${d}T08:00:00Z`, clock_out_at: `${d}T15:24:00Z` });
// Overtime 9h (London 08:00–17:00 = 07:00–16:00 UTC).
const overtime = (d) => ({ clock_in_at: `${d}T07:00:00Z`, clock_out_at: `${d}T16:00:00Z` });
// Short day, leaves 14:00 London (13:00 UTC) → misses 16:00 core end.
const shortDay = (d) => ({ clock_in_at: `${d}T08:00:00Z`, clock_out_at: `${d}T13:00:00Z` });

async function main() {
  // 1. Auth user
  const user = await rest("/auth/v1/admin/users", "POST", {
    email: EMAIL,
    password: PASSWORD,
    email_confirm: true,
  });
  const id = user.id;
  console.log("auth user:", id);

  // 2. Employee (managed by MANAGER_ID), core hours 10:00–16:00
  await rest("/rest/v1/employee", "POST", {
    id,
    name: "Test Employee",
    email: EMAIL,
    role: "employee",
    manager_id: MANAGER_ID,
    core_hours_start: "10:00",
    core_hours_end: "16:00",
    wtr_opted_out: false,
    employment_start_date: "2026-06-22",
    active: true,
  });

  // 3. Effective-dated schedule: 37h Mon–Fri, on the 5-week rota (anchor 11 Jul)
  await rest("/rest/v1/employee_schedule", "POST", {
    employee_id: id,
    effective_from: "2026-06-22",
    contracted_hours_per_week: 37,
    working_days: ["mon", "tue", "wed", "thu", "fri"],
    rota_anchor_saturday: "2026-07-11",
  });

  // 4. Time entries (Jun 22 – Jul 8). Jul 1 = holiday (no entry), Jul 7 = missing.
  const entries = [
    normal("2026-06-22"), normal("2026-06-23"), normal("2026-06-24"),
    normal("2026-06-25"), normal("2026-06-26"),
    overtime("2026-06-29"), normal("2026-06-30"),
    /* 2026-07-01 holiday */ normal("2026-07-02"), shortDay("2026-07-03"),
    normal("2026-07-06"), /* 2026-07-07 missing */ normal("2026-07-08"),
  ].map((e) => ({ ...e, employee_id: id, break_minutes: 0 }));
  await rest("/rest/v1/time_entry", "POST", entries);

  // 5. Holiday on 1 Jul (logged by the manager)
  await rest("/rest/v1/holiday_entry", "POST", {
    employee_id: id,
    date: "2026-07-01",
    logged_by: MANAGER_ID,
  });

  // 6. A pending flexi booking + a notification to the manager
  const booking = await rest(
    "/rest/v1/flexi_booking",
    "POST",
    { employee_id: id, date: "2026-07-20", hours_requested: 7.4, status: "pending" },
    { Prefer: "return=representation" },
  );
  await rest("/rest/v1/notification", "POST", {
    recipient_id: MANAGER_ID,
    type: "new_booking_pending",
    related_entity_type: "flexi_booking",
    related_entity_id: booking[0].id,
    message: "Test Employee requested 7.4h flexi on 2026-07-20.",
  });

  console.log("Seeded test employee:", EMAIL, "/", PASSWORD);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
