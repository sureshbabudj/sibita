import React, { useState } from 'react';
import { btnStyle, cardStyle, inputStyle, selectStyle } from '../styles.js';

const INITIAL_FORM = {
  app: 'FitTrack',
  kind: 'waitlist_ios',
  name: '',
  email: '',
  message: '',
  status: 'new',
  priority: 'normal',
};

export default function CreateTicketForm({ ingestKey, onCreated, onNotify }) {
  const [open, setOpen] = useState(true);
  const [form, setForm] = useState(INITIAL_FORM);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!ingestKey) {
      onNotify('err', 'Enter APP_INGEST_KEY at the top right to test /ingest');
      return;
    }

    const res = await fetch('/ingest', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-app-key': ingestKey,
      },
      body: JSON.stringify({ ...form, website: '' }),
    });

    if (res.status === 201) {
      onNotify('ok', 'Ticket created & forwarded to Discord!');
      setForm({ ...INITIAL_FORM, app: form.app });
      onCreated();
    } else if (res.status === 429) {
      onNotify('err', 'Rate limited or duplicate detected (429 Too Many Requests)');
    } else if (res.status === 401) {
      onNotify('err', 'Invalid APP_INGEST_KEY (401 Unauthorized)');
    } else {
      onNotify('err', `Failed to create ticket (${res.status})`);
    }
  };

  return (
    <section style={{ ...cardStyle, marginBottom: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <strong>Create / Simulate Ticket (POST /ingest)</strong>
        <button type="button" onClick={() => setOpen(!open)} style={{ ...btnStyle, background: '#334155' }}>
          {open ? 'Hide' : 'Show'}
        </button>
      </div>

      {open && (
        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 10, marginTop: 14 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <input required placeholder="App Name" value={form.app} onChange={(e) => setForm({ ...form, app: e.target.value })} style={inputStyle} />
            <select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} style={selectStyle}>
              <option value="waitlist_ios">waitlist_ios</option>
              <option value="waitlist_android">waitlist_android</option>
              <option value="bug">bug</option>
              <option value="feedback">feedback</option>
            </select>
            <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} style={selectStyle}>
              <option value="new">Status: new</option>
              <option value="in_progress">Status: in_progress</option>
              <option value="done">Status: done</option>
            </select>
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} style={selectStyle}>
              <option value="low">Priority: low</option>
              <option value="normal">Priority: normal</option>
              <option value="high">Priority: high</option>
            </select>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <input placeholder="User Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} style={inputStyle} />
            <input type="email" placeholder="User Email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} style={inputStyle} />
          </div>

          <textarea rows={2} placeholder="Message / Feedback..." value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} style={{ ...inputStyle, fontFamily: 'inherit' }} />

          <div>
            <button type="submit" style={btnStyle}>Submit Ticket</button>
          </div>
        </form>
      )}
    </section>
  );
}
