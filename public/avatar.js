// Avatares: cuatro piezas combinables. [color, ojos, boca, complemento]
export const COLORS = ['#f2b632', '#e4572e', '#2fa37c', '#4f8df5', '#f08fb0', '#8d6ae0', '#7cc4e8', '#a9c94a'];
const INK = '#14204a';
const line = `fill="none" stroke="${INK}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"`;

const EYES = [
  `<circle cx="38" cy="52" r="5" fill="${INK}"/><circle cx="62" cy="52" r="5" fill="${INK}"/>`,
  `<path d="M31 54q7-9 14 0M55 54q7-9 14 0" ${line}/>`,
  `<circle cx="38" cy="51" r="9" fill="#fff"/><circle cx="62" cy="51" r="9" fill="#fff"/><circle cx="41" cy="52" r="4.5" fill="${INK}"/><circle cx="65" cy="52" r="4.5" fill="${INK}"/>`,
  `<circle cx="38" cy="52" r="5" fill="${INK}"/><path d="M55 52h14" ${line}/>`,
  `<path d="M30 47h16a8 8 0 0 1-16 0zM54 47h16a8 8 0 0 1-16 0z" fill="#fff"/><path d="M30 47h16M54 47h16" ${line}/><circle cx="38" cy="50" r="3.4" fill="${INK}"/><circle cx="62" cy="50" r="3.4" fill="${INK}"/>`,
  `<circle cx="50" cy="50" r="13" fill="#fff"/><circle cx="50" cy="51" r="6" fill="${INK}"/>`,
];
const MOUTHS = [
  `<path d="M39 68q11 10 22 0" ${line}/>`,
  `<path d="M37 66h26q-2 14-13 14T37 66z" fill="${INK}"/><path d="M43 76q7-6 14 0-3 4-7 4t-7-4z" fill="#f0708a"/>`,
  `<path d="M42 71h16" ${line}/>`,
  `<circle cx="50" cy="71" r="6" fill="${INK}"/>`,
  `<path d="M40 70q8 4 20-4" ${line}/>`,
  `<path d="M38 67h24v8a4 4 0 0 1-4 4H42a4 4 0 0 1-4-4z" fill="#fff" stroke="${INK}" stroke-width="3"/><path d="M46 67v12M54 67v12" stroke="${INK}" stroke-width="2"/>`,
];
const EXTRAS = [
  '',
  // sombrero cordobés
  `<path d="M12 32h76" stroke="#dfe5f7" stroke-width="7" stroke-linecap="round"/><path d="M32 30V11h36v19z" fill="#dfe5f7"/><path d="M32 25h36" stroke="#e4572e" stroke-width="5"/>`,
  // flor
  `<g transform="translate(73 25)"><g fill="#d92f4b"><circle cx="0" cy="-8" r="8"/><circle cx="8" cy="-1" r="8"/><circle cx="5" cy="8" r="8"/><circle cx="-5" cy="8" r="8"/><circle cx="-8" cy="-1" r="8"/></g><circle r="5" fill="#ffe08a"/></g>`,
  // peineta
  `<path d="M29 26C24 4 40 1 50 1s26 3 21 25q-21-9-42 0z" fill="#b8682e"/><g fill="#f7e3c0"><circle cx="38" cy="13" r="3"/><circle cx="50" cy="10" r="3"/><circle cx="62" cy="13" r="3"/></g>`,
  // gafas de sol
  `<path d="M22 44h56" stroke="${INK}" stroke-width="4"/><path d="M25 44h22v7a11 9 0 0 1-22 0zM53 44h22v7a11 9 0 0 1-22 0z" fill="${INK}"/><path d="M30 48l5 6M58 48l5 6" stroke="#fff" stroke-width="2.5" stroke-linecap="round"/>`,
  // auriculares
  `<path d="M14 54C12 6 88 6 86 54" fill="none" stroke="#c3cdee" stroke-width="6"/><rect x="7" y="46" width="14" height="24" rx="6" fill="#e4572e"/><rect x="79" y="46" width="14" height="24" rx="6" fill="#e4572e"/>`,
  // corona
  `<path d="M28 27L25 5l13 10L50 2l12 13L75 5l-3 22q-22-6-44 0z" fill="#ffd23f" stroke="${INK}" stroke-width="3" stroke-linejoin="round"/>`,
  // gorra
  `<path d="M22 34C22 10 72 6 77 32z" fill="#4a6cf0"/><path d="M50 33h42q2 7-8 7-20 0-34-7z" fill="#3049b8"/>`,
];

export const PARTS = [
  { label: 'Color', size: COLORS.length },
  { label: 'Ojos', size: EYES.length },
  { label: 'Boca', size: MOUTHS.length },
  { label: 'Extra', size: EXTRAS.length },
];
export const randomAvatar = () => PARTS.map((p) => Math.floor(Math.random() * p.size));

export function avatarSvg([color, eyes, mouth, extra]) {
  return `<svg class="avatar" viewBox="0 0 100 100" aria-hidden="true">
    <path d="M50 19c25 0 36 14 36 37S74 95 50 95 14 79 14 56s11-37 36-37z" fill="${COLORS[color]}"/>
    ${EYES[eyes]}${MOUTHS[mouth]}${EXTRAS[extra]}</svg>`;
}
