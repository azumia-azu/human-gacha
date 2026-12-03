export function applyPatches(source, groups) {
  const edits = [];
  const enabled = {};
  const unavailable = [];

  for (const { id, requires, rules } of groups) {
    let failure = requires?.find(dependency => !enabled[dependency]);
    if (failure) failure = `requires ${failure}`;
    const groupEdits = [];
    if (!failure) {
      for (const { order, label, before, after, pattern } of rules) {
        const first = pattern ? new RegExp(pattern).exec(source) : null;
        const start = pattern ? first?.index ?? -1 : source.indexOf(before);
        const match = first?.[0] ?? before;
        const end = start + (match?.length ?? 0);
        const duplicate = start >= 0 && (pattern
          ? new RegExp(pattern).test(source.slice(end))
          : source.indexOf(before, start + 1) !== -1);
        const conflict = [...edits, ...groupEdits].some(edit =>
          order < edit.order ? end > edit.start : start < edit.end);
        if (start < 0 || duplicate || conflict) {
          const reason = start < 0 ? 'missing' : duplicate ? 'ambiguous' : 'out of order or overlapping';
          failure = `${label}: ${reason}`;
          break;
        }
        groupEdits.push({ order, start, end, replacement: pattern ? after.replace('$MATCH', () => match) : after });
      }
    }
    enabled[id] = !failure;
    if (failure) unavailable.push({ id, reason: failure });
    else edits.push(...groupEdits);
  }

  let cursor = 0;
  const parts = [];
  for (const { start, end, replacement } of edits.sort((a, b) => a.start - b.start)) {
    parts.push(source.slice(cursor, start), replacement.replace('__HUMAN_GACHA_CAPABILITIES__', () => JSON.stringify(enabled)));
    cursor = end;
  }
  parts.push(source.slice(cursor));
  return { html: parts.join(''), enabled, unavailable };
}

export function compileGroups(diff, css, saveSupportSource) {
  const hunks = [];
  for (const line of diff.split('\n').slice(2, -1)) {
    if (line.startsWith('@@ ')) hunks.push([]);
    else {
      if (!hunks.length || ![' ', '+', '-'].includes(line[0])) {
        throw new Error(`Unexpected diff line: ${line}`);
      }
      hunks.at(-1).push(line);
    }
  }
  if (hunks.length !== 46) throw new Error('Update the compatibility rules for the new homepage patch layout.');

  const added = (number, start, end) => {
    const lines = hunks[number - 1].filter(line => line.startsWith('+')).map(line => line.slice(1));
    return lines.slice(start, end).join('\n');
  };
  const exact = (order, label, lines = hunks[Math.floor(order) - 1]) => {
    const text = side => lines.filter(line => line[0] !== side).map(line => line.slice(1)).join('\n') + '\n';
    const before = text('+');
    const after = text('-').replace('__HUMAN_GACHA_SAVE_SUPPORT__', () => `(${saveSupportSource})`);
    if (!before.trim() || before === after) throw new Error(`Invalid patch rule: ${label}`);
    return { order, label, before, after };
  };
  const insert = (order, label, anchor, after) => {
    if (!after.trim()) throw new Error(`Missing markup for ${label}`);
    return { order, label, pattern: anchor.source, after };
  };
  const level = hunks[31];
  const levelSplit = level.findIndex(line => line.includes('// the save moves at once'));
  if (levelSplit < 0) throw new Error('Missing level rendering boundary.');
  const load = exact(8, 'load / readSave');
  const returning = "    hadArchiveSave=typeof raw==='object'&&!Array.isArray(raw);\n";
  const loadParts = load.before.split(returning);
  if (loadParts.length !== 2) throw new Error('Missing returning-player check in the load patch.');
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const loadRule = {
    order: load.order,
    label: load.label,
    pattern: `${escape(loadParts[0])}(?:${escape(returning)})?${escape(loadParts[1])}`,
    after: load.after,
  };
  const skillStyles = added(1).replace('<link rel="stylesheet" href="skills.css">', () => css.trimEnd());
  const packMarkup = added(3, 0, 8);
  const shelfButton = added(3, 10, 11);
  const saveButton = added(4).match(/<button\b[^>]*\bid="saveButton"[^>]*>.*?<\/button>/)?.[0];
  if (!saveButton) throw new Error('Missing save button markup.');

  return [
    {
      id: 'skills',
      rules: [
        insert(1, 'document head', /<\/head\s*>/, `<style id="human-gacha-skills">\n${skillStyles}\n</style>\n$MATCH`),
        insert(2, 'chestBadge', /<i\b[^>]*\bid=["']chestBadge["'][^>]*><\/i>\s*<\/button>/, `$MATCH\n${added(2, 1, 2)}`),
        insert(4, 'langButton', /<button\b[^>]*\bid=["']langButton["'][^>]*>[^<]*<\/button>/, `$MATCH${saveButton}`),
        insert(5, 'dialogTitle', /<h2\b[^>]*\bid=["']dialogTitle["'][^>]*>[^<]*<\/h2>/, `$MATCH\n${added(5, 2, 5)}`),
        exact(7, 'skill definitions'),
        loadRule,
        insert(8.5, 'storeSave', /function storeSave\(\)\{\s*try\{localStorage\.setItem\(STORE,JSON\.stringify\(save\)\);storageIssue=false;\}\s*catch\{storageIssue=true;\}/, '$MATCH'),
        exact(21, 'skill dialog'),
        exact(31, 'save transfer'),
        exact(32, 'renderLevel', level.slice(0, levelSplit)),
      ],
    },
    {
      id: 'packs',
      requires: ['skills'],
      rules: [
        insert(3, 'marketView section', /<section\b[^>]*\bid=["']marketView["'][^>]*>/, `${packMarkup}\n$MATCH`),
        ...[
          [6, 'portrait'], [9, 'packExp'], [10, 'views'], [11, 'reveal queue'],
          [12, 'quick reveal'], [13, 'result controls'], [14, 'reveal effects'], [15, 'pack charge'],
          [16, 'tear duration'], [17, 'prepare next pack'], [18, 'collectPendingPack'],
          [19, 'opening state'], [20, 'show open pack'], [22, 'pack overview'], [23, 'resultBack'],
        ].map(([order, label]) => exact(order, label)),
        exact(32.5, 'gainExp', level.slice(levelSplit)),
        ...[
          [33, 'credit pending EXP'], [34, 'settle EXP'], [35, 'level-up display'],
          [36, 'EXP particles'], [37, 'EXP visual fill'], [38, 'EXP queue'],
          [39, 'EXP particle count'], [40, 'EXP units'], [41, 'queued level-up'],
          [42, 'levelUpDialog'], [43, 'level-up reward text'], [44, 'dialog close'],
        ].map(([order, label]) => exact(order, label)),
      ],
    },
    {
      id: 'market',
      requires: ['skills'],
      rules: [
        insert(3.5, 'marketTimer', /<p\b[^>]*\bid=["']marketTimer["'][^>]*>[^<]*<\/p>/, `$MATCH\n${shelfButton}\n`),
        ...[
          [24, 'shelf schedule'], [25, 'marketState'], [26, 'market stock and cooldown'],
          [27, 'market render'], [28, 'market tick'], [29, 'market claims'], [30, 'shelf claims'],
        ].map(([order, label]) => exact(order, label)),
      ],
    },
    {
      id: 'merge',
      requires: ['skills', 'market'],
      rules: [exact(45, 'chest inventory'), exact(46, 'chest reward')],
    },
  ];
}
