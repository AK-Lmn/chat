// What can be attached to a task, and what to say when something is left out. The classic page (src/page.js) repeats
// these numbers and strings inline because it cannot import this file; test/attach-limits.test.js keeps the two in step.
export const MAX_FILES = 3;
// Decimal, so the "5 MB" shown in the menu and the limit agree: 5 MiB would let 5,242,880 B through under a "5 MB" label.
export const MAX_TOTAL_BYTES = 5_000_000;

// Megabytes with one decimal, rounded up, so a file that was turned away never reads as "5 MB" next to a limit of 5 MB.
export const mb = (bytes) => Math.ceil(bytes / 1e5) / 10 + ' MB';

const LIMIT = 'Files can total up to ' + mb(MAX_TOTAL_BYTES) + '.';

// Which of the picked files go in. Files beyond the free slots are named, not dropped silently (#365); a file that would
// take the total over the limit is named with its size. `have` and `picked` are lists of {name, size}.
export function planAttach(have, picked) {
  const room = Math.max(0, MAX_FILES - have.length);
  let used = have.reduce((n, f) => n + (f.size || 0), 0);
  const take = [];
  const rejected = [];
  for (const f of picked.slice(0, room)) {
    if (f.size > MAX_TOTAL_BYTES) rejected.push(f.name + ' is ' + mb(f.size) + '. ' + LIMIT);
    else if (used + f.size > MAX_TOTAL_BYTES) rejected.push(f.name + ' would make ' + mb(used + f.size) + ' in all. ' + LIMIT);
    else { take.push(f); used += f.size; }
  }
  return {take, left: picked.slice(room).map((f) => f.name), rejected};
}

// One message for the whole pick: what was turned away and why, then what was kept and what was left out.
export function attachNotice({kept, left, rejected}) {
  const out = [...rejected];
  if (left.length) out.push((kept.length ? 'Attached ' + kept.join(', ') + '. ' : '') + 'Left out ' + left.join(', ') + ' (' + MAX_FILES + ' files at most).');
  return out.join(' ');
}
