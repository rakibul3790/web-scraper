// Name suggestions while you type, and the name tags you pin.
// Works offline: a small list of well-known names, the names you used before,
// and names written with capital letters in your words. Bangla spellings meet
// English ones ("মেসি" suggests "Lionel Messi"), and small slips are fine ("mesi").
import { store } from './core.js';

const KNOWN = [
  // football
  'Lionel Messi', 'Cristiano Ronaldo', 'Neymar', 'Kylian Mbappe', 'Erling Haaland', 'Jude Bellingham', 'Vinicius Junior', 'Mohamed Salah',
  'Kevin De Bruyne', 'Harry Kane', 'Robert Lewandowski', 'Luka Modric', 'Lamine Yamal', 'Pedri', 'Rodri', 'Bukayo Saka', 'Phil Foden',
  'Bruno Fernandes', 'Marcus Rashford', 'Antoine Griezmann', 'Karim Benzema', 'Virgil van Dijk', 'Son Heung-min', 'Lautaro Martinez',
  'Julian Alvarez', 'Emiliano Martinez', 'Angel Di Maria', 'Federico Valverde', 'Florian Wirtz', 'Jamal Musiala', 'Cole Palmer',
  'Martin Odegaard', 'Declan Rice', 'Rafael Leao', 'Victor Osimhen', 'Sadio Mane', 'Zlatan Ibrahimovic', 'Thomas Muller',
  'Manuel Neuer', 'Toni Kroos', 'Sergio Ramos', 'Andres Iniesta', 'Xavi Hernandez', 'Ronaldinho', 'Zinedine Zidane', 'Diego Maradona',
  'Pele', 'Thierry Henry', 'Wayne Rooney', 'David Beckham', 'Kaka', 'Luis Suarez', 'Hamza Choudhury', 'Jamal Bhuyan',
  'Pep Guardiola', 'Carlo Ancelotti', 'Jurgen Klopp', 'Lionel Scaloni', 'Jose Mourinho', 'Xabi Alonso', 'Mikel Arteta',
  // cricket
  'Shakib Al Hasan', 'Tamim Iqbal', 'Mushfiqur Rahim', 'Mahmudullah', 'Mashrafe Mortaza', 'Mustafizur Rahman', 'Liton Das',
  'Najmul Hossain Shanto', 'Taskin Ahmed', 'Mehidy Hasan Miraz', 'Towhid Hridoy', 'Virat Kohli', 'Rohit Sharma', 'MS Dhoni',
  'Sachin Tendulkar', 'Jasprit Bumrah', 'Shubman Gill', 'Babar Azam', 'Shaheen Afridi', 'Mohammad Rizwan', 'Joe Root', 'Ben Stokes',
  'Steve Smith', 'Pat Cummins', 'Travis Head', 'Kane Williamson', 'Rashid Khan', 'AB de Villiers', 'Chris Gayle',
  // other sport and public figures
  'Usain Bolt', 'Roger Federer', 'Rafael Nadal', 'Novak Djokovic', 'Carlos Alcaraz', 'Serena Williams', 'LeBron James', 'Stephen Curry',
  'Michael Jordan', 'Lewis Hamilton', 'Max Verstappen', 'Muhammad Yunus', 'Elon Musk', 'Sundar Pichai', 'Taylor Swift',
  'Shah Rukh Khan', 'Salman Khan', 'Shakib Khan', 'Rabindranath Tagore', 'Kazi Nazrul Islam', 'Humayun Ahmed', 'Albert Einstein'
];

const BN_CONS = {
  'ক': 'k', 'খ': 'kh', 'গ': 'g', 'ঘ': 'gh', 'ঙ': 'ng', 'চ': 'ch', 'ছ': 'ch', 'জ': 'j', 'ঝ': 'jh', 'ঞ': 'n', 'ট': 't', 'ঠ': 'th',
  'ড': 'd', 'ঢ': 'dh', 'ণ': 'n', 'ত': 't', 'থ': 'th', 'দ': 'd', 'ধ': 'dh', 'ন': 'n', 'প': 'p', 'ফ': 'f', 'ব': 'b', 'ভ': 'bh',
  'ম': 'm', 'য': 'j', 'র': 'r', 'ল': 'l', 'শ': 'sh', 'ষ': 'sh', 'স': 's', 'হ': 'h', 'ড়': 'r', 'ঢ়': 'rh', 'য়': 'y', 'ৎ': 't',
  'ং': 'ng', 'ঃ': 'h', 'ঁ': ''
};
const BN_VOW = {
  'অ': 'o', 'আ': 'a', 'ই': 'i', 'ঈ': 'i', 'উ': 'u', 'ঊ': 'u', 'ঋ': 'ri', 'এ': 'e', 'ঐ': 'oi', 'ও': 'o', 'ঔ': 'ou',
  'া': 'a', 'ি': 'i', 'ী': 'i', 'ু': 'u', 'ূ': 'u', 'ৃ': 'ri', 'ে': 'e', 'ৈ': 'oi', 'ো': 'o', 'ৌ': 'ou', '্': ''
};
const fold = (s) => String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().normalize('NFC');
const bnToLatin = (s) => [...String(s).normalize('NFC')].map((c) => (BN_CONS[c] != null ? BN_CONS[c] : BN_VOW[c] != null ? BN_VOW[c] : /[ঀ-৿]/.test(c) ? '' : c)).join('');
export function nameKey(w) {
  return bnToLatin(fold(w)).replace(/ph/g, 'f').replace(/ck/g, 'k').replace(/q/g, 'k').replace(/w/g, 'o').replace(/y/g, 'i')
    .replace(/z/g, 'j').replace(/x/g, 'ks').replace(/v/g, 'b').replace(/c(?!h)/g, 'k').replace(/th/g, 't').replace(/dh/g, 'd')
    .replace(/kh/g, 'k').replace(/gh/g, 'g').replace(/bh/g, 'b').replace(/sh/g, 's').replace(/[^a-z0-9]/g, '').replace(/(.)\1+/g, '$1');
}
function dist(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
const wordsOf = (s) => fold(s).split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean);

/** Does the typed word look like the start of (or a slip of) this name word? */
function fits(typed, nameWord) {
  const t = nameKey(typed), n = nameKey(nameWord);
  if (t.length < 3 || !n) return false;
  if (n.startsWith(t)) return true;
  return t.length >= 4 && dist(t, n.slice(0, Math.max(t.length, Math.min(n.length, t.length + 1)))) <= 1;
}

const NOT_NAME = new Set('the a an and or of in on at for to with by from is are was how what when where which who why news latest best top new full video videos youtube highlights goals goal stats skills interview today live score match vs show find give tell list about photo photos image images'.split(' '));

export const recentNames = {
  list() { return store.get('names', []); },
  add(n) { const l = [n, ...this.list().filter((x) => x.toLowerCase() !== n.toLowerCase())].slice(0, 30); store.set('names', l); }
};

/** Names written with capital letters in the text ("goals by Lionel Messi" → "Lionel Messi"). */
function capitalRuns(text) {
  const toks = String(text).split(/\s+/);
  const runs = [];
  let cur = [];
  toks.forEach((t, i) => {
    const w = t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (w && /^\p{Lu}/u.test(w) && !NOT_NAME.has(w.toLowerCase()) && !(i === 0 && toks.length > 1 && !/^\p{Lu}/u.test((toks[1] || '').replace(/^[^\p{L}]+/u, '')))) cur.push(w);
    else { if (cur.length) runs.push(cur.join(' ')); cur = []; }
  });
  if (cur.length) runs.push(cur.join(' '));
  return runs;
}

/** Up to 3 names to offer for what you are typing, leaving out the ones already pinned. */
export function suggestNames(text, pinned = []) {
  const taken = new Set(pinned.map((p) => p.toLowerCase()));
  const out = [];
  const add = (n) => { if (n && !taken.has(n.toLowerCase()) && !out.some((x) => x.toLowerCase() === n.toLowerCase())) out.push(n); };
  const typed = wordsOf(text).filter((w) => !NOT_NAME.has(w));
  if (!typed.length) return [];
  const pool = [...recentNames.list(), ...KNOWN];
  // best: a known name that fits the last word(s) you typed
  const last = typed.slice(-2);
  const scored = [];
  for (const n of pool) {
    const nw = wordsOf(n);
    let s = 0;
    for (const t of last) if (nw.some((w) => fits(t, w))) s += t === last[last.length - 1] ? 2 : 1;
    if (s) scored.push([n, s + (nw.some((w) => nameKey(w) === nameKey(last[last.length - 1])) ? 1 : 0)]);
  }
  scored.sort((a, b) => b[1] - a[1]);
  // a name you typed in full beats names that only share its first word
  const full = scored.filter(([n]) => wordsOf(n).every((w) => typed.some((t) => nameKey(t) === nameKey(w))));
  (full.length ? full : scored).slice(0, 3).forEach(([n]) => add(n));
  capitalRuns(text).forEach(add);
  return out.slice(0, 3);
}
