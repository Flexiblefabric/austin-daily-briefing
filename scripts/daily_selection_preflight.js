/**
 * ADB-DAILY-SELECTION-PREFLIGHT-0.1 — staged pure-JS daily evidence check.
 * Requires pinned SelectionEvidenceContract.gs in the same execution scope.
 * No network, storage, delivery or logging. Not authorized as a replacement
 * for the production Python CLI until separately tested and promoted.
 */
function adbValidateDailySelectionPreflightV1(bundle) {
  const R = (condition, message) => { if (!condition) throw new Error('Daily selection: ' + message); };
  const obj = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  const text = x => typeof x === 'string' && x.trim().length > 0;
  const meaningful = x => text(x) && !['pass','true','unknown','n/a','none','material update','new information','material update after prior coverage','no prior normalized key'].includes(x.trim().toLowerCase());
  const prefix = 'ADB-SELECTION-NOTE-1 ';
  const suffix = ' Awaiting Resend dispatcher delivery.';
  const stamp = x => {
    R(text(x) && /(?:Z|[+-]\d\d:\d\d)$/.test(x) && Number.isFinite(Date.parse(x)), 'invalid timestamp or offset');
    return Date.parse(x);
  };
  R(obj(bundle) && Array.isArray(bundle.rows) && bundle.rows.length > 0, 'bundle or rows missing');
  R(obj(bundle.profiles) && Object.keys(bundle.profiles).length > 0, 'profile snapshots missing');
  const cutoff = stamp(bundle.cutoff);
  function source(s) {
    R(obj(s) && typeof s.url === 'string' && /^https?:\/\/[^\s/@]+(?:[/?#]|$)/i.test(s.url) && !/[<>"\\]/.test(s.url), 'source URL missing');
    R(s.access === 'read', 'source must have been read');
    R(stamp(s.accessed_at) <= cutoff, 'source access after cutoff');
    R(meaningful(s.locator), 'source locator missing');
    if (s.published_at != null) R(stamp(s.published_at) <= cutoff, 'publication after cutoff');
    else R(meaningful(s.timestamp_note), 'unknown publication time needs a note');
  }
  const contexts = new Map();
  const jsonRows = bundle.rows.map(row => {
    const notes = row.notes;
    R(typeof notes === 'string' && notes.startsWith(prefix) && notes.endsWith(suffix) && notes.length < 45000, 'exact delivery-pending note envelope required');
    const json = notes.slice(prefix.length, -suffix.length);
    const note = JSON.parse(json);
    R(obj(note), 'note object required');
    if (Object.prototype.hasOwnProperty.call(note, 'context')) {
      R(!contexts.has(row.profile_id), 'duplicate context carrier');
      contexts.set(row.profile_id, note.context);
    }
    return {...row, notes: prefix + json};
  });
  const checked = adbValidateSelectionEvidence({...bundle, rows: jsonRows});
  R(checked.contract === 'ADB-SELECTION-JS-1.1' && checked.rows === bundle.rows.length, 'base evidence validation mismatch');
  for (const [profileId, profile] of Object.entries(bundle.profiles)) {
    const prefs = profile.preferences;
    R(obj(prefs) && Object.keys(prefs).length > 0, 'MFY preference snapshot missing');
    R(Object.values(prefs).every(v => ['High','Normal','Off'].includes(v)), 'unrecognized MFY preference');
    const enabled = new Set(Object.keys(prefs).filter(k => prefs[k] !== 'Off'));
    const ctx = contexts.get(profileId);
    const search = ctx && ctx.mfy_search;
    R(obj(search) && search.independent === true, 'independent MFY research required');
    R(Array.isArray(search.checks), 'MFY research checks must be an array');
    const covered = new Set();
    for (const check of search.checks) {
      R(obj(check) && Array.isArray(check.interest_ids) && check.interest_ids.length > 0 && check.interest_ids.every(text), 'MFY research must identify saved interests');
      R(check.interest_ids.every(i => enabled.has(i)), 'MFY research references missing or Off interests');
      R(meaningful(check.query_or_path) && meaningful(check.finding), 'actual MFY query/path and finding required');
      source(check.source);
      check.interest_ids.forEach(i => covered.add(i));
    }
    const ranked = ctx.mfy.ranked;
    R(!ranked.length || ctx.mfy.slots > 0, 'eligible MFY candidates cannot be suppressed with zero capacity');
    if (enabled.size) {
      R(search.checks.length > 0, 'enabled interests require MFY research');
      R(ranked.every(c => covered.has(c.fit.interest_id)), 'MFY candidate interest missing from research evidence');
      if (!ranked.length) R(covered.size === enabled.size, 'empty MFY pool requires research across enabled interests');
    } else R(!search.checks.length && !ranked.length, 'all-Off profile cannot have MFY research or candidates');
  }
  return {contract:'ADB-DAILY-SELECTION-PREFLIGHT-0.1', rows:checked.rows, profiles:contexts.size};
}
