const API_BASE = ""; // same origin, so "" keeps it relative (e.g. /api/contacts)

// Map HubSpot internal dealstage values to friendly labels
const DEAL_STAGE_LABELS = {
  appointmentscheduled: "Trial started",
  qualifiedtobuy: "Active trial user",
  closedwon: "Converted to paid subscription",
  closedlost: "Trial ended without conversion",
};

async function fetchJSON(path, options = {}) {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });

  if (!res.ok) {
    let msg = `Request failed with status ${res.status}`;
    try {
      const text = await res.text();
      if (text) msg = text;
    } catch (e) {}
    throw new Error(msg);
  }

  return res.json();
}

async function postJSON(path, body) {
  return fetchJSON(path, {
    method: "POST",
    body: JSON.stringify(body),
  });
}


/**
 * ErrorAlert
 * - Takes an `error` string (err.message)
 * - If it looks like JSON from the API, parses it and renders a rich card
 * - Otherwise, falls back to a simple message
 */
function ErrorAlert({ error }) {
  if (!error) return null;

  let parsed = null;
  try {
    parsed = JSON.parse(error);
  } catch (e) {
    // not JSON, fall back
  }

  if (!parsed || typeof parsed !== "object") {
    return (
      <div className="error-card">
        <strong>Error:</strong> {error}
      </div>
    );
  }

  const title = parsed.error || "Error";
  const details = parsed.details || {};
  const status = details.status;
  const message = details.message;
  const correlationId = details.correlationId;
  const category = details.category;

  // Try to extract "Existing ID: 181671809923" from message
  let existingId = null;
  if (typeof message === "string") {
    const match = message.match(/Existing ID:\s*([0-9]+)/i);
    if (match) {
      existingId = match[1];
    }
  }

  // Build HubSpot contact link if we have an Existing ID
  const hubSpotContactUrl = existingId
    ? `https://app.hubspot.com/contacts/50773705/record/0-1/${existingId}`
    : null;

  // Build logfetch link if we have a correlationId
  let logfetchUrl = null;
  if (correlationId) {
    const today = new Date();
    const year = today.getFullYear();
    const month = today.getMonth() + 1; // 1-based
    const day = today.getDate();
    const dateParam = `${year}-${month}-${day}`; // e.g. 2025-12-3
    logfetchUrl = `https://private.hubteam.com/logfetch/correlationId-traces?date=${encodeURIComponent(
      dateParam
    )}&correlationId=${encodeURIComponent(correlationId)}`;
  }

  return (
    <div className="error-card">
      <div className="error-card-header">
        <span className="error-pill">Error</span>
        {category && <span className="error-category">{category}</span>}
      </div>
      <h4 className="error-title">{title}</h4>
      {message && <p className="error-message">{message}</p>}
      <dl className="error-meta">
        {status && (
          <>
            <dt>Status</dt>
            <dd>{status}</dd>
          </>
        )}
        {correlationId && (
          <>
            <dt>Correlation ID</dt>
            <dd>
              {logfetchUrl ? (
                <a href={logfetchUrl} target="_blank" rel="noreferrer">
                  {correlationId}
                </a>
              ) : (
                correlationId
              )}
            </dd>
          </>
        )}
        {existingId && (
          <>
            <dt>Existing Contact</dt>
            <dd>
              {hubSpotContactUrl ? (
                <a href={hubSpotContactUrl} target="_blank" rel="noreferrer">
                  Open contact {existingId} in HubSpot
                </a>
              ) : (
                existingId
              )}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}

function App() {
  const [contacts, setContacts] = React.useState([]);
  const [selectedContact, setSelectedContact] = React.useState(null);
  const [loadingContacts, setLoadingContacts] = React.useState(false);
  const [contactsError, setContactsError] = React.useState(null);

  React.useEffect(() => {
    loadContacts();
  }, []);

  async function loadContacts() {
    setLoadingContacts(true);
    setContactsError(null);
    try {
      const data = await fetchJSON("/api/contacts");
      // backend likely returns { results: [...] }
      setContacts(data.results || data);
    } catch (err) {
      setContactsError(err.message);
    } finally {
      setLoadingContacts(false);
    }
  }

  function handleSelectContact(c) {
    setSelectedContact(c);
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>Breezy Admin Panel</h1>
        <p>Manage customers and Breezy Premium subscriptions via HubSpot</p>
      </header>

      <main className="layout">
        <section className="column">
          <h2>Contacts</h2>
          <ContactForm onCreated={loadContacts} />

          {loadingContacts && <p>Loading contacts…</p>}
          <ErrorAlert error={contactsError} />

          <ContactsTable
            contacts={contacts}
            selectedContact={selectedContact}
            onSelect={handleSelectContact}
          />
        </section>

        <section className="column">
          <h2>Deals</h2>
          {selectedContact ? (
            <DealsSection contact={selectedContact} />
          ) : (
            <p>Select a contact on the left to view and create deals.</p>
          )}
        </section>
      </main>
    </div>
  );
}

function ContactForm({ onCreated }) {
  const [form, setForm] = React.useState({
    firstname: "",
    lastname: "",
    email: "",
    phone: "",
    address: "",
  });
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState("");
  const [success, setSuccess] = React.useState("");

  function handleChange(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      await fetchJSON("/api/contacts", {
        method: "POST",
        body: JSON.stringify({
          properties: {
            firstname: form.firstname,
            lastname: form.lastname,
            email: form.email,
            phone: form.phone || undefined,
            address: form.address || undefined,
          },
        }),
      });

      setSuccess("Contact created in HubSpot.");
      setForm({
        firstname: "",
        lastname: "",
        email: "",
        phone: "",
        address: "",
      });

      onCreated && onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="card" onSubmit={handleSubmit}>
      <h3>Create Contact</h3>

      <div className="grid grid-2">
        <label>
          First name*
          <input
            name="firstname"
            value={form.firstname}
            onChange={handleChange}
            required
          />
        </label>

      <label>
          Last name*
          <input
            name="lastname"
            value={form.lastname}
            onChange={handleChange}
            required
          />
        </label>
      </div>

      <label>
        Email*
        <input
          type="email"
          name="email"
          value={form.email}
          onChange={handleChange}
          required
        />
      </label>

      <label>
        Phone
        <input
          name="phone"
          value={form.phone}
          onChange={handleChange}
        />
      </label>

      <label>
        Address
        <input
          name="address"
          value={form.address}
          onChange={handleChange}
        />
      </label>

      <button type="submit" disabled={submitting}>
        {submitting ? "Syncing…" : "Sync to HubSpot"}
      </button>

      {success && <p className="success">{success}</p>}
      <ErrorAlert error={error} />
    </form>
  );
}

function ContactsTable({ contacts, selectedContact, onSelect }) {
  if (!contacts || contacts.length === 0) {
    return <p>No contacts found yet.</p>;
  }

  return (
    <div className="card">
      <h3>Existing Contacts</h3>
      <div className="table-wrapper">
        <table className="table">
          <thead>
            <tr>
              <th>First Name</th>
              <th>Last Name</th>
              <th>Email</th>
              <th>Job Title</th>
              <th>Company</th>
            </tr>
          </thead>
          <tbody>
            {contacts.map((c) => {
              const p = c.properties || c;
              const isSelected = selectedContact && selectedContact.id === c.id;

              return (
                <tr
                  key={c.id}
                  className={isSelected ? "selected" : ""}
                  onClick={() => onSelect(c)}
                >
                  <td>{p.firstname || ""}</td>
                  <td>{p.lastname || ""}</td>
                  <td>{p.email || ""}</td>
                  <td>{p.jobtitle || ""}</td>
                  <td>{p.company || ""}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">Click a row to see that contact’s deals.</p>
    </div>
  );
}


function DealsSection({ contact }) {
  const [deals, setDeals] = React.useState([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState("");
  const [aiSummary, setAiSummary] = React.useState("");
  const [aiError, setAiError] = React.useState("");
  const [aiLoading, setAiLoading] = React.useState(false);

  React.useEffect(() => {
    loadDeals();
    setAiSummary("");
    setAiError("");
  }, [contact.id]);

  async function loadDeals() {
    setLoading(true);
    setError("");
    try {
      const data = await fetchJSON(`/api/contacts/${contact.id}/deals`);
      setDeals(data.results || data);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleGenerateSummary() {
    setAiLoading(true);
    setAiError("");
    setAiSummary("");

    try {
      const data = await postJSON("/api/ai/contact-summary", {
        contactId: contact.id,
      });
      setAiSummary(data.summary || "");
    } catch (err) {
      setAiError(err.message);
    } finally {
      setAiLoading(false);
    }
  }

  const name =
    (contact.properties?.firstname || "") +
    " " +
    (contact.properties?.lastname || "");

  return (
    <div className="card">
      <h3>Deals for {name.trim() || "selected contact"}</h3>

      <DealForm contactId={contact.id} onCreated={loadDeals} />

      {loading && <p>Loading deals…</p>}
      <ErrorAlert error={error} />

      <DealsTable deals={deals} />

      <div style={{ marginTop: 12, borderTop: "1px solid #edf0f5", paddingTop: 10 }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 6,
          }}
        >
          <span style={{ fontSize: 12, fontWeight: 600, color: "#253858" }}>
            AI-Powered Customer Insight
          </span>
          <button onClick={handleGenerateSummary} disabled={aiLoading}>
            {aiLoading ? "Generating…" : "Generate AI Summary"}
          </button>
        </div>
        <ErrorAlert error={aiError} />
        {aiSummary ? (
          <div className="card" style={{ background: "#f8fafc", boxShadow: "none", borderColor: "#d0d7e2" }}>
            <p style={{ fontSize: 12, color: "#6c7a93", margin: "0 0 4px" }}>
              Generated summary for this contact and their deals:
            </p>
            <div
              style={{
                fontSize: 12,
                whiteSpace: "pre-wrap",
                color: "#172b4d",
              }}
            >
              {aiSummary}
            </div>
          </div>
        ) : (
          <p className="hint">
            Use the AI summary to quickly understand this customer’s status and next best action.
          </p>
        )}
      </div>
    </div>
  );
}


function DealForm({ contactId, onCreated }) {
  const [form, setForm] = React.useState({
    dealname: "Breezy Premium Subscription",
    amount: "99",
    // default to converted paid subscription
    dealstage: "closedwon",
  });
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState("");
  const [success, setSuccess] = React.useState("");

  function handleChange(e) {
    setForm({ ...form, [e.target.name]: e.target.value });
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setSubmitting(true);
    setError("");
    setSuccess("");

    try {
      await fetchJSON("/api/deals", {
        method: "POST",
        body: JSON.stringify({
          dealProperties: {
            dealname: form.dealname,
            amount: form.amount,
            dealstage: form.dealstage,
          },
          contactId,
        }),
      });

      setSuccess("Deal created in HubSpot.");
      onCreated && onCreated();
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="deal-form" onSubmit={handleSubmit}>
      <div className="grid grid-2">
        <label>
          Deal name
          <input
            name="dealname"
            value={form.dealname}
            onChange={handleChange}
            required
          />
        </label>

        <label>
          Amount
          <input
            type="number"
            name="amount"
            value={form.amount}
            onChange={handleChange}
            required
          />
        </label>
      </div>

      <label>
        Stage
        <select
          name="dealstage"
          value={form.dealstage}
          onChange={handleChange}
        >
          <option value="appointmentscheduled">
            {DEAL_STAGE_LABELS.appointmentscheduled}
          </option>
          <option value="qualifiedtobuy">
            {DEAL_STAGE_LABELS.qualifiedtobuy}
          </option>
          <option value="closedwon">
            {DEAL_STAGE_LABELS.closedwon}
          </option>
          <option value="closedlost">
            {DEAL_STAGE_LABELS.closedlost}
          </option>
        </select>
      </label>

      <button type="submit" disabled={submitting}>
        {submitting ? "Creating deal…" : "Create Deal"}
      </button>

      {success && <p className="success">{success}</p>}
      <ErrorAlert error={error} />
    </form>
  );
}

function DealsTable({ deals }) {
  if (!deals || deals.length === 0) {
    return <p>No deals found for this contact.</p>;
  }

  return (
    <div className="table-wrapper">
      <table className="table">
        <thead>
          <tr>
            <th>Deal name</th>
            <th>Amount</th>
            <th>Stage</th>
          </tr>
        </thead>
        <tbody>
          {deals.map((d) => {
            const p = d.properties || d;
            const internalStage = p.dealstage;
            const label =
              DEAL_STAGE_LABELS[internalStage] || internalStage || "Unknown";

            return (
              <tr key={d.id}>
                <td>{p.dealname}</td>
                <td>{p.amount}</td>
                <td>{label}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(<App />);
