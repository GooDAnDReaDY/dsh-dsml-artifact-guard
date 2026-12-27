function parseVersion(value) {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+([0-9A-Za-z.-]+))?$/);
  if (!match) return null;
  return {
    major: match[1],
    minor: match[2],
    patch: match[3],
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

function compareNumericStrings(a, b) {
  const left = a.replace(/^0+/, '') || '0';
  const right = b.replace(/^0+/, '') || '0';
  if (left.length !== right.length) return left.length < right.length ? -1 : 1;
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function isNumericIdentifier(value) {
  return value.length > 0 && [...value].every((ch) => ch >= '0' && ch <= '9');
}

function comparePrereleaseIdentifier(a, b) {
  const aNum = isNumericIdentifier(a);
  const bNum = isNumericIdentifier(b);
  if (aNum && bNum) return compareNumericStrings(a, b);
  if (aNum) return -1;
  if (bNum) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function compareSemver(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  if (!a || !b) return null;
  for (const key of ['major', 'minor', 'patch']) {
    const diff = compareNumericStrings(a[key], b[key]);
    if (diff !== 0) return diff;
  }
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const len = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < len; i += 1) {
    if (a.prerelease[i] === undefined) return -1;
    if (b.prerelease[i] === undefined) return 1;
    const diff = comparePrereleaseIdentifier(a.prerelease[i], b.prerelease[i]);
    if (diff !== 0) return diff;
  }
  return 0;
}

function inc(value) {
  return (BigInt(value) + 1n).toString();
}

function upperBound(version, op) {
  const parsed = parseVersion(version);
  if (!parsed) return null;
  if (op === '~') {
    return `${parsed.major}.${inc(parsed.minor)}.0-0`;
  }
  if (parsed.major !== '0') return `${inc(parsed.major)}.0.0-0`;
  if (parsed.minor !== '0') return `0.${inc(parsed.minor)}.0-0`;
  return `0.0.${inc(parsed.patch)}-0`;
}

function testComparator(host, token) {
  const match = token.match(/^(>=|<=|>|<|=|\^|~)?(.+)$/);
  if (!match) return false;
  const op = match[1] || '=';
  const version = match[2].trim();
  const parsed = parseVersion(version);
  if (!parsed) return false;
  const cmp = compareSemver(host, version);
  if (cmp === null) return false;
  if (op === '>=') return cmp >= 0;
  if (op === '<=') return cmp <= 0;
  if (op === '>') return cmp > 0;
  if (op === '<') return cmp < 0;
  if (op === '=') return cmp === 0;
  if (op === '^') {
    const upper = upperBound(version, '^');
    return cmp >= 0 && compareSemver(host, upper) < 0;
  }
  if (op === '~') {
    const upper = upperBound(version, '~');
    return cmp >= 0 && compareSemver(host, upper) < 0;
  }
  return false;
}

export function satisfiesDshRange(hostVersion, enginesDsh) {
  if (enginesDsh === undefined || enginesDsh === null) return true;
  if (typeof enginesDsh !== 'string') return false;
  const range = enginesDsh.trim();
  if (!range) return true;
  if (!parseVersion(hostVersion)) return false;
  return range.split('||').some((clause) => {
    const normalized = clause.replace(/(>=|<=|>|<|=|\^|~)\s+/g, '$1').trim();
    if (!normalized) return true;
    const tokens = normalized.split(/[\s,]+/).filter(Boolean);
    return tokens.every((token) => testComparator(hostVersion, token));
  });
}
