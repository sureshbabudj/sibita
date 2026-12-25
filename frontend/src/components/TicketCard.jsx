import React, { useState } from 'react';
import { badgeStyle, btnStyle, cardStyle, inputStyle, selectStyle } from '../styles.js';

export default function TicketCard({ ticket, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ ...ticket });

  const saveEdit = async () => {
    await onUpdate(ticket.id, {
      app: draft.app,
      kind: draft.kind,
      name: draft.name,
      email: draft.email,
      message: draft.message,
      status: draft.status,
      priority: draft.priority,
    });
    setEditing(false);
  };

  if (editing) {
    return (
      <div style={cardStyle}>
        <div style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 8 }}>
            <input value={draft.app} onChange={(e) => setDraft({ ...draft, app: e.target.value })} style={inputStyle} />
            <input value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value })} style={inputStyle} />
            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} style={inputStyle} placeholder="Name" />
            <input value={draft.email} onChange={(e) => setDraft({ ...draft, email: e.target.value })} style={inputStyle} placeholder="Email" />
          </div>
          <textarea rows={2} value={draft.message} onChange={(e) => setDraft({ ...draft, message: e.target.value })} style={{ ...inputStyle, fontFamily: 'inherit' }} />
          <div style={{ display: 'flex', gap: 8 }}>
            <select value={draft.status} onChange={(e) => setDraft({ ...draft, status: e.target.value })} style={selectStyle}>
              <option value="new">new</option>
              <option value="in_progress">in_progress</option>
              <option value="done">done</option>
            </select>
            <select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value })} style={selectStyle}>
              <option value="low">low</option>
              <option value="normal">normal</option>
              <option value="high">high</option>
            </select>
            <button onClick={saveEdit} style={btnStyle}>Save All Changes</button>
            <button onClick={() => setEditing(false)} style={{ ...btnStyle, background: '#475569' }}>Cancel</button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div style={cardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
        <div>
          <span style={{ color: '#64748b', marginRight: 8 }}>#{ticket.id}</span>
          <span style={badgeStyle}>{ticket.app}</span>
          <span style={{ ...badgeStyle, background: '#334155' }}>{ticket.kind}</span>
          <strong style={{ marginLeft: 8 }}>{ticket.name || 'Anonymous'}</strong>
          {ticket.email && <span style={{ color: '#94a3b8', marginLeft: 8 }}>({ticket.email})</span>}
        </div>
        <small style={{ color: '#64748b' }}>{ticket.created_at} UTC</small>
      </div>

      {ticket.message && <p style={{ margin: '8px 0', color: '#e2e8f0' }}>{ticket.message}</p>}

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        <select value={ticket.status} onChange={(e) => onUpdate(ticket.id, { status: e.target.value })} style={selectStyle}>
          <option value="new">Status: New</option>
          <option value="in_progress">Status: In Progress</option>
          <option value="done">Status: Done</option>
        </select>

        <select value={ticket.priority} onChange={(e) => onUpdate(ticket.id, { priority: e.target.value })} style={selectStyle}>
          <option value="low">Priority: Low</option>
          <option value="normal">Priority: Normal</option>
          <option value="high">Priority: High</option>
        </select>

        <button onClick={() => { setDraft({ ...ticket }); setEditing(true); }} style={{ ...btnStyle, background: '#334155', marginLeft: 'auto' }}>
          Edit Fields
        </button>
        <button onClick={() => onDelete(ticket.id)} style={{ ...btnStyle, background: '#7f1d1d' }}>
          Delete
        </button>
      </div>
    </div>
  );
}
