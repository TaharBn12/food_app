/** ESPN names a competition "eng.1": the part before the first dot is its country or federation. */
const NAMES = {
  eng: 'إنجلترا', esp: 'إسبانيا', ita: 'إيطاليا', ger: 'ألمانيا', fra: 'فرنسا', uefa: 'أوروبا (UEFA)', fifa: 'العالم (FIFA)',
  conmebol: 'أمريكا الجنوبية', concacaf: 'أمريكا الشمالية والوسطى', caf: 'أفريقيا', afc: 'آسيا',
  ned: 'هولندا', por: 'البرتغال', tur: 'تركيا', ksa: 'السعودية', sco: 'اسكتلندا', bel: 'بلجيكا', col: 'كولومبيا', bra: 'البرازيل', arg: 'الأرجنتين',
  usa: 'الولايات المتحدة', mex: 'المكسيك', aus: 'أستراليا', aut: 'النمسا', bol: 'بوليفيا', can: 'كندا', chi: 'تشيلي', chn: 'الصين', crc: 'كوستاريكا',
  cyp: 'قبرص', den: 'الدنمارك', ecu: 'الإكوادور', egy: 'مصر', gha: 'غانا', gre: 'اليونان', gua: 'غواتيمالا', hon: 'هندوراس', idn: 'إندونيسيا',
  ind: 'الهند', irl: 'أيرلندا', isr: 'إسرائيل', jam: 'جامايكا', jpn: 'اليابان', ken: 'كينيا', mys: 'ماليزيا', nga: 'نيجيريا', nir: 'أيرلندا الشمالية',
  nor: 'النرويج', par: 'باراغواي', per: 'بيرو', rsa: 'جنوب أفريقيا', rus: 'روسيا', sgp: 'سنغافورة', slv: 'السلفادور', sui: 'سويسرا', swe: 'السويد',
  tha: 'تايلاند', uga: 'أوغندا', uru: 'أوروغواي', ven: 'فنزويلا', wal: 'ويلز', uae: 'الإمارات', qat: 'قطر', irn: 'إيران', vie: 'فيتنام',
  club: 'الأندية', global: 'دولية',
};
const FIRST = Object.keys(NAMES).slice(0, 20);

export const countryOf = (slug) => slug.split('.')[0].toLowerCase();
export const countryName = (code) => NAMES[code] ?? code.toUpperCase();
/** The most followed first, then by name. */
export const countryOrder = (a, b) => (FIRST.indexOf(a) + 1 || 99) - (FIRST.indexOf(b) + 1 || 99) || countryName(a).localeCompare(countryName(b), 'ar');
/** Divisions by their number (eng.1, eng.2 …), then cups and the rest. */
const level = (slug) => { const n = slug.split('.')[1]; return /^\d+$/.test(n) ? Number(n) : 100; };
export const byRankInCountry = (a, b) => level(a.slug) - level(b.slug) || a.name.localeCompare(b.name);
