'use strict';

// Wait for the renderer's real result before removing an overlay invitation.
class NotificationActions {
  constructor(timeout = 30000) {
    this.timeout = timeout;
    this.seq = 0;
    this.pending = new Map();
  }
  run(sender, id, index) {
    if (sender.isDestroyed()) return Promise.reject(new Error('Launcher window closed'));
    return new Promise((resolve, reject) => {
      const request = String(++this.seq);
      const timer = setTimeout(() => {
        this.pending.delete(request);
        reject(new Error('No response from launcher'));
      }, this.timeout);
      timer.unref?.();
      this.pending.set(request, { sender, resolve, reject, timer });
      try { sender.send('app:notificationAction', { request, id, index }); }
      catch (error) {
        clearTimeout(timer);
        this.pending.delete(request);
        reject(error);
      }
    });
  }
  finish(sender, result) {
    const item = this.pending.get(result?.request);
    if (!item || item.sender !== sender) return false;
    this.pending.delete(result.request);
    clearTimeout(item.timer);
    if (result.error) item.reject(new Error(String(result.error).slice(0, 200)));
    else item.resolve();
    return true;
  }
}
module.exports = { NotificationActions };
