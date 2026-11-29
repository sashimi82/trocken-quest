// Welche Erinnerung ist jetzt fällig? Reine Logik, ohne Datenbank (testbar).
// Alle Texte sind bewusst neutral: Nichts deutet auf das Thema der App hin.
export const MESSAGES: Record<string, { text: string; view: string }> = {
  trinken: { text: 'Trinken nicht vergessen 💧', view: 'heute' },
  training: { text: 'Zeit fürs Training 💪', view: 'training' },
  eintragen: { text: 'Hast du alles eingetragen?', view: 'heute' },
  scan: { text: 'Kurze Pause machen und aufs WC', view: 'heute' },
  abend: { text: 'Abendroutine nicht vergessen 🌙', view: 'heute' },
  morgen: { text: 'Guten Morgen! Bitte kurz eintragen ✏️', view: 'heute' }
};
export const AUTO_KINDS = ['trinken', 'training', 'eintragen'];
export const DEFAULT_REMINDERS: any = {
  trinken: { on: true, time: '12:00' },
  training: { on: true, time: '16:00' },
  eintragen: { on: false, time: '19:30' },
  onlyOpen: true,
  weekend: true
};
export function reminderSettings(s: any): any {
  const r = (s && s.reminders) || {};
  const out: any = { onlyOpen: r.onlyOpen !== false, weekend: r.weekend !== false };
  for (const k of AUTO_KINDS) out[k] = Object.assign({}, DEFAULT_REMINDERS[k], r[k] || {});
  return out;
}
// Zeit in der Schweiz; der App-Tag beginnt wie in der App um 3 Uhr
export function zurichNow(d = new Date()): { day: string; minutes: number; weekday: number } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Zurich', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short' })
    .formatToParts(d).map((p) => [p.type, p.value]));
  let minutes = (+parts.hour) * 60 + (+parts.minute);
  let day = parts.year + '-' + parts.month + '-' + parts.day;
  let wd = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(parts.weekday);
  if (minutes < 180) { // vor 3 Uhr zählt noch zum Vortag
    const prev = new Date(Date.UTC(+parts.year, +parts.month - 1, +parts.day - 1));
    day = prev.toISOString().slice(0, 10); wd = (wd + 6) % 7;
  }
  return { day, minutes, weekday: wd };
}
const toMin = (t: string) => { const [h, m] = String(t || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
// sent: heute schon automatisch gesendete Arten; quests: questId -> Anzahl heute
export function dueReminders(settings: any, now: { minutes: number; weekday: number }, sent: Set<string>, quests: Record<string, number>): string[] {
  const r = reminderSettings(settings);
  if (!r.weekend && now.weekday >= 5) return [];
  const out: string[] = [];
  for (const k of AUTO_KINDS) {
    const c = r[k];
    if (!c.on || sent.has(k)) continue;
    const t = toMin(c.time);
    if (now.minutes < t || now.minutes >= t + 60) continue;   // nur innerhalb einer Stunde nach der Zeit
    if (r.onlyOpen) {
      const q = (settings.quests || []).find((x: any) => x.id === k) || {};
      if (k === 'trinken' && (quests.trinken || 0) >= Math.ceil((q.times || 4) / 2)) continue;
      if (k === 'training') {
        if ((quests.training || 0) > 0) continue;
        if (now.weekday === 6 && (q.daysPerWeek || 6) < 7) continue;   // Sonntag ist Ruhetag
      }
    }
    out.push(k);
  }
  return out;
}
