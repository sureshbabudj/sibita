import React, { useEffect, useState } from 'react';
import CreateTicketForm from './components/CreateTicketForm.jsx';
import TicketCard from './components/TicketCard.jsx';
import { btnStyle, inputStyle, selectStyle } from './styles.js';

export default function App() {
  const [secret, setSecret] = useState(() => localStorage.getItem('admin_secret') || '');
  const [ingestKey, setIngestKey] = useState(() => localStorage.getItem('app_ingest_key') || '');
  const [tickets, setTickets] = useState([]);
  const [appFilter, setAppFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [banner, setBanner] = useState({ type: '', text: '' });

  const fetchTickets = async () => {
    if (!secret) return;
    const params = new URLSearchParams();
    if (appFilter) params.set('app', appFilter);
    if (statusFilter) params.set('status', statusFilter);

    const res = await fetch(`/api/tickets?${params}`, {
      headers: { 'x-admin-secret': secret },
    });
    if (res.status === 401) {
      setBanner({ type: 'err', text: 'Invalid ADMIN_SECRET' });
      return;
    }
    if (res.ok) {
      setBanner({ type: '', text: '' });
      setTickets(await res.json());
    }
  };

  useEffect(() => {
    fetchTickets();
  }, [secret, appFilter, statusFilter]);

  const handleUpdate = async (id, patch) => {
    const res = await fetch(`/api/tickets/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-admin-secret': secret },
      body: JSON.stringify(patch),
    });
    if (res.ok) fetchTickets();
  };

  const handleDelete = async (id) => {
    await fetch(`/api/tickets/${id}`, {
      method: 'DELETE',
      headers: { 'x-admin-secret': secret },
    });
    fetchTickets();
  };

  const uniqueApps = [...new Set(tickets.map((t) => t.app))];

  return (
    <div style={{ maxWidth: 1100, margin: '0 auto', padding: 24 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center', marginBottom: 20 }}>
        <h2 style={{ margin: 0 }}>App Leads & Support Triage ({tickets.length})</h2>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="password"
            placeholder="APP_INGEST_KEY..."
            value={ingestKey}
            onChange={(e) => {
              setIngestKey(e.target.value);
              localStorage.setItem('app_ingest_key', e.target.value);
            }}
            style={inputStyle}
          />
          <input
            type="password"
            placeholder="ADMIN_SECRET..."
            value={secret}
            onChange={(e) => {
              setSecret(e.target.value);
              localStorage.setItem('admin_secret', e.target.value);
            }}
            style={inputStyle}
          />
        </div>
      </header>

      {banner.text && (
        <div style={{ padding: '10px 14px', borderRadius: 6, marginBottom: 16, background: banner.type === 'err' ? '#7f1d1d' : '#14532d', color: '#fff' }}>
          {banner.text}
        </div>
      )}

      <CreateTicketForm
        ingestKey={ingestKey}
        onCreated={fetchTickets}
        onNotify={(type, text) => setBanner({ type, text })}
      />

      <div style={{ display: 'flex', gap: 12, marginBottom: 20 }}>
        <select value={appFilter} onChange={(e) => setAppFilter(e.target.value)} style={selectStyle}>
          <option value="">All Apps</option>
          {uniqueApps.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>

        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={selectStyle}>
          <option value="">All Statuses</option>
          <option value="new">New</option>
          <option value="in_progress">In Progress</option>
          <option value="done">Done</option>
        </select>

        <button onClick={fetchTickets} style={btnStyle}>Refresh</button>
      </div>

      <div style={{ display: 'grid', gap: 12 }}>
        {tickets.map((t) => (
          <TicketCard key={t.id} ticket={t} onUpdate={handleUpdate} onDelete={handleDelete} />
        ))}
      </div>
    </div>
  );
}
