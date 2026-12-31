'use strict';

// Actions stay available after the corner banner fades. Callbacks never leave
// the main process; the overlay receives only ids, labels and display data.
class OverlayNotices {
  constructor(now = Date.now) {
    this.now = now;
    this.items = [];
    this.seq = 0;
  }
  add(data) {
    this.prune();
    if (data.key) this.items = this.items.filter(n => n.key !== data.key);
    const actions = (data.actions || []).filter(a => typeof a.onClick === 'function').slice(0, 2);
    const at = this.now();
    const ms = data.ms || 6000;
    const item = { ...data, id: ++this.seq, at, ms, actions, busy: false, error: '',
      expires: at + (actions.length ? 5 * 60 * 1000 : ms) };
    this.items.push(item);
    // Routine news cannot evict an unanswered invitation.
    const ordinary = this.items.filter(n => !n.actions.length).slice(-4);
    const actionable = this.items.filter(n => n.actions.length).slice(-20);
    this.items = this.items.filter(n => ordinary.includes(n) || actionable.includes(n));
    return item.id;
  }
  prune() {
    this.items = this.items.filter(n => this.now() < n.expires && (!n.valid || n.valid()));
  }
  dismiss(id) {
    this.prune();
    const item = this.items.find(n => n.id === id);
    if (!item || item.busy) return false;
    this.items = this.items.filter(n => n !== item);
    return true;
  }
  view(n) {
    const { id, title, text, kind, icon, face, avatar, thumb, busy, error } = n;
    return { id, title, text, kind, icon, face, avatar, thumb, busy, error,
      actions: n.actions.map(a => ({ label: a.label })) };
  }
  hud() {
    this.prune();
    return this.items.filter(n => this.now() - n.at < n.ms).slice(-4).map(n => ({ ...this.view(n), left: Math.max(0, n.ms - (this.now() - n.at)) }));
  }
  pending() {
    this.prune();
    return this.items.filter(n => n.actions.length).map(n => this.view(n));
  }
  async respond(id, index) {
    this.prune();
    const item = this.items.find(n => n.id === id);
    if (!item || item.busy || !Number.isInteger(index) || !item.actions[index]) return false;
    item.busy = true;
    item.error = '';
    try {
      await item.actions[index].onClick();
      this.items = this.items.filter(n => n !== item);
      return true;
    } catch (e) {
      item.error = String(e.message || e).slice(0, 200);
      return false;
    } finally {
      item.busy = false;
    }
  }
}

module.exports = { OverlayNotices };
