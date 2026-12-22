export interface SplitStopLabel {
  communePrefix?: string;
  mainName: string;
}

const KNOWN_MULTI_WORD_COMMUNES = [
  'LES PONTS DE CE',
  'LES PONTS-DE-CE',
  'LES PONTS DE CÉ',
  'LES PONTS-DE-CÉ',
  'LA MEMBROLLE-SUR-LONGUENÉE',
  'LA MEMBROLLE SUR LONGUENEE',
  'SAINT-BARTHÉLEMY-D’ANJOU',
  'SAINT-BARTHELEMY-D’ANJOU',
  "SAINT-BARTHÉLEMY-D'ANJOU",
  "SAINT-BARTHELEMY-D'ANJOU",
  'SAINT-SYLVAIN-D’ANJOU',
  "SAINT-SYLVAIN-D'ANJOU",
  'SAINTE-GEMMES-SUR-LOIRE',
  'SAINT-CLÉMENT-DE-LA-PLACE',
  'SAINT-LAMBERT-LA-POTHERIE',
  'SAINT-LÉGER-DES-BOIS',
  'SAINT-JEAN-DE-LINIÈRES',
  'SAINT-MARTIN-DU-FOUILLOUX',
  'MONTREUIL-JUIGNÉ',
  'MONTREUIL-JUIGNE',
  'MÛRS-ÉRIGNÉ',
  'MURS-ERIGNE',
  'LONGUENÉE-EN-ANJOU',
  'VERRIÈRES-EN-ANJOU',
  'RIVES-DU-LOIR-EN-ANJOU',
  'BRISSAC LOIRE AUBANCE',
  'LOIRE-AUTHION',
  'BOUCHEMAINE',
  'BEAUCOUZÉ',
  'BEAUCOUZE',
  'AVRILLÉ',
  'AVRILLE',
  'TRÉLAZÉ',
  'TRELAZE',
  'ÉCOUFLANT',
  'ECOUFLANT',
  'ANGERS',
  'CHOLET',
  'SAUMUR',
  'NANTES',
  'MONTPELLIER',
  'PARIS',
];

/**
 * Separates an ALL-CAPS commune prefix (e.g. "AVRILLÉ Plateau Mayenne") into
 * { communePrefix: "AVRILLÉ", mainName: "Plateau Mayenne" } so labels wrap
 * cleanly across max 2 lines and never stack one character per row.
 */
export function splitStopCommuneAndName(rawName: string): SplitStopLabel {
  const clean = (rawName || '').trim().replace(/\s+/g, ' ');
  if (!clean) return { mainName: '' };

  const upper = clean.toUpperCase();
  for (const prefix of KNOWN_MULTI_WORD_COMMUNES) {
    if (upper.startsWith(prefix + ' ') && clean.length > prefix.length + 2) {
      return {
        communePrefix: clean.slice(0, prefix.length).trim(),
        mainName: clean.slice(prefix.length).trim(),
      };
    }
  }

  // Generic ALL-CAPS first word(s) followed by Title Case word(s), e.g. "PELLOUAILLES Centre"
  const m = clean.match(/^([A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ'-]{4,}(?:\s+[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ'-]{2,})?)\s+([A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ][a-zàâäçéèêëîïôöùûüÿ'0-9].*)$/);
  if (m) {
    return {
      communePrefix: m[1],
      mainName: m[2],
    };
  }

  return { mainName: clean };
}
