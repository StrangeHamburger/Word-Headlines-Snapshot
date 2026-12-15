/**
 * 新闻大致地点推断：把条目定位到所属国家内的一个近似城市/地区，
 * 供首页 3D→平面过渡的「新闻位置」标记使用。
 *
 * 规则：
 * 1. 条目自带 place 字段（{ label, lon, lat } 或 placeLon/placeLat）优先；
 * 2. 否则在标题（原文/译文）与摘要中匹配内置地名词表；只匹配条目所属国家的
 *    地点，避免国际新闻把平面图带离本国版面；
 * 3. 匹配不到时回退到国家首都（没有首都配置则回退国家中心点）。
 *
 * 词表覆盖 feeds.json 中启用的国家主要城市与常见地区；新增国家/城市直接在这里补条目。
 */

/** 各国首都：兜底位置。 */
export const CAPITALS = {
  US: { label: '华盛顿', lon: -77.04, lat: 38.90 },
  BR: { label: '巴西利亚', lon: -47.88, lat: -15.79 },
  CA: { label: '渥太华', lon: -75.70, lat: 45.42 },
  MX: { label: '墨西哥城', lon: -99.13, lat: 19.43 },
  GB: { label: '伦敦', lon: -0.13, lat: 51.51 },
  DE: { label: '柏林', lon: 13.40, lat: 52.52 },
  FR: { label: '巴黎', lon: 2.35, lat: 48.86 },
  IT: { label: '罗马', lon: 12.50, lat: 41.90 },
  ES: { label: '马德里', lon: -3.70, lat: 40.42 },
  JP: { label: '东京', lon: 139.69, lat: 35.68 },
  KR: { label: '首尔', lon: 126.97, lat: 37.57 },
  IN: { label: '新德里', lon: 77.21, lat: 28.61 },
  ID: { label: '雅加达', lon: 106.85, lat: -6.21 },
  AU: { label: '堪培拉', lon: 149.13, lat: -35.28 },
  ZA: { label: '比勒陀利亚', lon: 28.19, lat: -25.75 },
  CN: { label: '北京', lon: 116.41, lat: 39.90 },
  RU: { label: '莫斯科', lon: 37.62, lat: 55.75 },
};

const place = (label, lon, lat, aliases) => ({ label, lon, lat, aliases });

/** 按国家分组的常用地点词表（alias 支持中文、英文与常见当地写法）。 */
export const PLACES = {
  US: [
    place('华盛顿', -77.04, 38.90, ['华盛顿', 'Washington, D.C.', 'Washington DC', 'Washington']),
    place('纽约', -74.01, 40.71, ['纽约', 'New York', 'NYC', 'Manhattan', 'Brooklyn']),
    place('迈阿密', -80.19, 25.76, ['迈阿密', 'Miami']),
    place('洛杉矶', -118.24, 34.05, ['洛杉矶', 'Los Angeles']),
    place('芝加哥', -87.63, 41.88, ['芝加哥', 'Chicago']),
    place('旧金山', -122.42, 37.77, ['旧金山', 'San Francisco']),
    place('休斯敦', -95.37, 29.76, ['休斯敦', '休斯顿', 'Houston']),
    place('波士顿', -71.06, 42.36, ['波士顿', 'Boston']),
    place('西雅图', -122.33, 47.61, ['西雅图', 'Seattle']),
    place('亚特兰大', -84.39, 33.75, ['亚特兰大', 'Atlanta']),
    place('阿拉斯加', -149.90, 61.22, ['阿拉斯加', 'Alaska']),
    place('夏威夷', -157.86, 21.31, ['夏威夷', 'Hawaii']),
  ],
  BR: [
    place('巴西利亚', -47.88, -15.79, ['巴西利亚', 'Brasília', 'Brasilia']),
    place('圣保罗', -46.63, -23.55, ['圣保罗', 'São Paulo', 'Sao Paulo']),
    place('里约热内卢', -43.17, -22.91, ['里约热内卢', '里约', 'Rio de Janeiro']),
    place('马托格罗索', -53.10, -12.60, ['马托格罗索', 'Mato Grosso']),
    place('亚马孙', -60.00, -3.10, ['亚马孙', '亚马逊', 'Amazonas', 'Amazônia', 'Amazon']),
    place('米纳斯吉拉斯', -44.00, -18.50, ['米纳斯吉拉斯', 'Minas Gerais']),
    place('巴伊亚', -41.70, -12.97, ['巴伊亚', 'Bahia', 'Salvador']),
    place('萨尔瓦多', -38.50, -12.97, ['萨尔瓦多', 'Salvador']),
    place('阿雷格里港', -51.23, -30.03, ['阿雷格里港', 'Porto Alegre']),
    place('累西腓', -34.88, -8.05, ['累西腓', 'Recife']),
  ],
  CA: [
    place('渥太华', -75.70, 45.42, ['渥太华', 'Ottawa']),
    place('多伦多', -79.38, 43.65, ['多伦多', 'Toronto']),
    place('温哥华', -123.12, 49.28, ['温哥华', 'Vancouver']),
    place('蒙特利尔', -73.57, 45.50, ['蒙特利尔', 'Montreal', 'Montréal']),
    place('卡尔加里', -114.07, 51.05, ['卡尔加里', 'Calgary']),
    place('奥科托克斯', -113.98, 50.72, ['奥科托克斯', 'Okotoks']),
    place('阿尔伯塔', -113.49, 53.93, ['阿尔伯塔', 'Alberta']),
    place('安大略', -79.38, 43.65, ['安大略', 'Ontario']),
    place('魁北克', -71.21, 46.81, ['魁北克', 'Quebec', 'Québec']),
  ],
  MX: [
    place('墨西哥城', -99.13, 19.43, ['墨西哥城', 'Mexico City', 'Ciudad de México', 'CDMX']),
    place('蒙特雷', -100.32, 25.67, ['蒙特雷', 'Monterrey']),
    place('瓜达拉哈拉', -103.35, 20.66, ['瓜达拉哈拉', 'Guadalajara']),
    place('蒂华纳', -117.04, 32.51, ['蒂华纳', 'Tijuana']),
    place('新莱昂', -100.32, 25.67, ['新莱昂', 'Nuevo León', 'Nuevo Leon']),
    place('哈利斯科', -103.35, 20.66, ['哈利斯科', 'Jalisco']),
    place('瓦哈卡', -96.73, 17.07, ['瓦哈卡', 'Oaxaca']),
    place('坎昆', -86.85, 21.16, ['坎昆', 'Cancún', 'Cancun']),
  ],
  GB: [
    place('伦敦', -0.13, 51.51, ['伦敦', 'London']),
    place('曼彻斯特', -2.24, 53.48, ['曼彻斯特', 'Manchester']),
    place('爱丁堡', -3.19, 55.95, ['爱丁堡', 'Edinburgh']),
    place('格拉斯哥', -4.25, 55.86, ['格拉斯哥', 'Glasgow']),
    place('贝尔法斯特', -5.93, 54.60, ['贝尔法斯特', 'Belfast']),
    place('加的夫', -3.18, 51.48, ['加的夫', 'Cardiff']),
    place('利物浦', -2.99, 53.41, ['利物浦', 'Liverpool']),
    place('伯明翰', -1.89, 52.49, ['伯明翰', 'Birmingham']),
  ],
  DE: [
    place('柏林', 13.40, 52.52, ['柏林', 'Berlin']),
    place('慕尼黑', 11.58, 48.14, ['慕尼黑', 'Munich', 'München', 'Muenchen']),
    place('汉堡', 9.99, 53.55, ['汉堡', 'Hamburg']),
    place('法兰克福', 8.68, 50.11, ['法兰克福', 'Frankfurt']),
    place('马格德堡', 11.63, 52.13, ['马格德堡', 'Magdeburg']),
    place('萨克森-安哈尔特', 11.63, 52.13, ['萨克森-安哈尔特', 'Sachsen-Anhalt', 'Saxony-Anhalt']),
    place('巴伐利亚', 11.58, 48.14, ['巴伐利亚', 'Bavaria', 'Bayern']),
    place('北莱茵-威斯特法伦', 6.96, 50.94, ['北莱茵-威斯特法伦', 'North Rhine-Westphalia', 'Nordrhein-Westfalen']),
    place('科隆', 6.96, 50.94, ['科隆', 'Cologne', 'Köln']),
  ],
  FR: [
    place('巴黎', 2.35, 48.86, ['巴黎', 'Paris']),
    place('马赛', 5.37, 43.30, ['马赛', 'Marseille']),
    place('里昂', 4.84, 45.76, ['里昂', 'Lyon']),
    place('图卢兹', 1.44, 43.60, ['图卢兹', 'Toulouse']),
    place('尼斯', 7.27, 43.70, ['尼斯', 'Nice']),
    place('波尔多', -0.58, 44.84, ['波尔多', 'Bordeaux']),
    place('加来', 1.86, 50.95, ['加来', 'Calais']),
  ],
  IT: [
    place('罗马', 12.50, 41.90, ['罗马', 'Rome', 'Roma']),
    place('米兰', 9.19, 45.46, ['米兰', 'Milan', 'Milano']),
    place('那不勒斯', 14.27, 40.85, ['那不勒斯', 'Naples', 'Napoli']),
    place('莱科', 9.40, 45.85, ['莱科', 'Lecco']),
    place('伦巴第', 9.19, 45.46, ['伦巴第', 'Lombardy', 'Lombardia']),
    place('都灵', 7.69, 45.07, ['都灵', 'Turin', 'Torino']),
    place('佛罗伦萨', 11.26, 43.77, ['佛罗伦萨', 'Florence', 'Firenze']),
    place('博洛尼亚', 11.34, 44.49, ['博洛尼亚', 'Bologna']),
  ],
  ES: [
    place('马德里', -3.70, 40.42, ['马德里', 'Madrid']),
    place('巴塞罗那', 2.17, 41.39, ['巴塞罗那', 'Barcelona']),
    place('加泰罗尼亚', 2.17, 41.39, ['加泰罗尼亚', 'Catalonia', 'Catalunya']),
    place('瓦伦西亚', -0.38, 39.47, ['瓦伦西亚', 'Valencia']),
    place('塞维利亚', -5.98, 37.39, ['塞维利亚', 'Seville', 'Sevilla']),
    place('毕尔巴鄂', -2.93, 43.26, ['毕尔巴鄂', 'Bilbao']),
    place('加利西亚', -8.54, 42.88, ['加利西亚', 'Galicia']),
  ],
  JP: [
    place('东京', 139.69, 35.68, ['东京', '東京', 'Tokyo']),
    place('大阪', 135.50, 34.69, ['大阪', 'Osaka']),
    place('京都', 135.77, 35.01, ['京都', 'Kyoto']),
    place('名古屋', 136.91, 35.18, ['名古屋', 'Nagoya']),
    place('札幌', 141.35, 43.06, ['札幌', 'Sapporo']),
    place('福冈', 130.40, 33.59, ['福冈', '福岡', 'Fukuoka']),
    place('冲绳', 127.68, 26.21, ['冲绳', '沖縄', 'Okinawa']),
    place('仙台', 140.87, 38.27, ['仙台', 'Sendai']),
  ],
  KR: [
    place('首尔', 126.97, 37.57, ['首尔', '서울', 'Seoul']),
    place('釜山', 129.08, 35.18, ['釜山', '부산', 'Busan']),
    place('仁川', 126.70, 37.46, ['仁川', '인천', 'Incheon']),
    place('大邱', 128.60, 35.87, ['大邱', '대구', 'Daegu']),
    place('光州', 126.85, 35.16, ['光州', '광주', 'Gwangju']),
  ],
  IN: [
    place('新德里', 77.21, 28.61, ['新德里', 'New Delhi', 'Delhi', '德里']),
    place('孟买', 72.88, 19.08, ['孟买', 'Mumbai', 'Bombay']),
    place('班加罗尔', 77.59, 12.97, ['班加罗尔', 'Bengaluru', 'Bangalore']),
    place('加尔各答', 88.36, 22.57, ['加尔各答', 'Kolkata', 'Calcutta']),
    place('金奈', 80.27, 13.08, ['金奈', 'Chennai', 'Madras']),
    place('古吉拉特', 72.57, 23.02, ['古吉拉特', 'Gujarat']),
    place('克什米尔', 74.80, 34.08, ['克什米尔', 'Kashmir']),
    place('旁遮普', 75.34, 31.33, ['旁遮普', 'Punjab']),
    place('北方邦', 80.90, 26.85, ['北方邦', 'Uttar Pradesh']),
  ],
  ID: [
    place('雅加达', 106.85, -6.21, ['雅加达', 'Jakarta']),
    place('三马林达', 117.15, -0.50, ['三马林达', 'Samarinda']),
    place('泗水', 112.75, -7.26, ['泗水', 'Surabaya']),
    place('巴厘', 115.19, -8.65, ['巴厘', 'Bali', 'Denpasar']),
    place('万隆', 107.61, -6.92, ['万隆', 'Bandung']),
    place('棉兰', 98.67, 3.59, ['棉兰', 'Medan']),
    place('巴布亚', 137.00, -4.00, ['巴布亚', 'Papua']),
  ],
  AU: [
    place('堪培拉', 149.13, -35.28, ['堪培拉', 'Canberra']),
    place('悉尼', 151.21, -33.87, ['悉尼', 'Sydney']),
    place('墨尔本', 144.96, -37.81, ['墨尔本', 'Melbourne']),
    place('布里斯班', 153.03, -27.47, ['布里斯班', 'Brisbane']),
    place('珀斯', 115.86, -31.95, ['珀斯', 'Perth']),
    place('阿德莱德', 138.60, -34.93, ['阿德莱德', 'Adelaide']),
    place('霍巴特', 147.33, -42.88, ['霍巴特', 'Hobart']),
    place('达尔文', 130.84, -12.46, ['达尔文', 'Darwin']),
    place('新南威尔士', 151.21, -33.87, ['新南威尔士', 'New South Wales', 'NSW']),
    place('维多利亚', 144.96, -37.81, ['维多利亚', 'Victoria']),
  ],
  ZA: [
    place('比勒陀利亚', 28.19, -25.75, ['比勒陀利亚', 'Pretoria']),
    place('约翰内斯堡', -28.05, -26.20, ['约翰内斯堡', 'Johannesburg', 'Joburg']),
    place('开普敦', 18.42, -33.92, ['开普敦', 'Cape Town']),
    place('德班', 31.02, -29.86, ['德班', 'Durban']),
    place('索韦托', 27.85, -26.25, ['索韦托', 'Soweto']),
    place('布隆方丹', 26.16, -29.09, ['布隆方丹', 'Bloemfontein']),
  ],
  CN: [
    place('北京', 116.41, 39.90, ['北京', 'Beijing', 'Пекин']),
    place('上海', 121.47, 31.23, ['上海', 'Shanghai', 'Шанхай']),
    place('广州', 113.26, 23.13, ['广州', 'Guangzhou', 'Кантон']),
    place('深圳', 114.06, 22.54, ['深圳', 'Shenzhen']),
    place('重庆', 106.55, 29.56, ['重庆', 'Chongqing']),
    place('成都', 104.07, 30.57, ['成都', 'Chengdu']),
    place('武汉', 114.31, 30.59, ['武汉', 'Wuhan']),
    place('西安', 108.94, 34.34, ['西安', 'Xi’an', "Xi'an"]),
    place('天津', 117.20, 39.13, ['天津', 'Tianjin']),
    place('杭州', 120.16, 30.27, ['杭州', 'Hangzhou']),
    place('南京', 118.80, 32.06, ['南京', 'Nanjing']),
    place('香港', 114.17, 22.32, ['香港', 'Hong Kong']),
    place('台湾', 121.56, 25.03, ['台湾', '台湾地区', 'Taiwan', '台北', 'Taipei']),
    place('新疆', 87.62, 43.79, ['新疆', 'Xinjiang', '乌鲁木齐', 'Ürümqi', 'Urumqi']),
    place('西藏', 91.11, 29.65, ['西藏', 'Tibet', '拉萨', 'Lhasa']),
  ],
  RU: [
    place('莫斯科', 37.62, 55.75, ['莫斯科', 'Moscow', 'Москва', 'Москвы', 'Москве']),
    place('圣彼得堡', 30.34, 59.93, ['圣彼得堡', 'Saint Petersburg', 'St Petersburg', 'Санкт-Петербург', 'Петербург']),
    place('符拉迪沃斯托克', 131.89, 43.12, ['符拉迪沃斯托克', '海参崴', 'Vladivostok', 'Владивосток']),
    place('新西伯利亚', 82.92, 55.03, ['新西伯利亚', 'Novosibirsk', 'Новосибирск']),
    place('叶卡捷琳堡', 60.60, 56.84, ['叶卡捷琳堡', 'Yekaterinburg', 'Екатеринбург']),
    place('喀山', 49.11, 55.79, ['喀山', 'Kazan', 'Казань']),
    place('下诺夫哥罗德', 44.00, 56.33, ['下诺夫哥罗德', 'Nizhny Novgorod', 'Нижний Новгород']),
    place('索契', 39.73, 43.60, ['索契', 'Sochi', 'Сочи']),
    place('摩尔曼斯克', 33.08, 68.97, ['摩尔曼斯克', 'Murmansk', 'Мурманск']),
    place('库尔斯克', 36.19, 51.73, ['库尔斯克', 'Kursk', 'Курск']),
    place('别尔哥罗德', 36.59, 50.60, ['别尔哥罗德', 'Belgorod', 'Белгород']),
    place('罗斯托夫', 39.72, 47.24, ['罗斯托夫', 'Rostov', 'Ростов']),
    place('格罗兹尼', 45.70, 43.32, ['格罗兹尼', 'Grozny', 'Грозный', '车臣', 'Chechnya']),
  ],
};

function normalise(text) {
  return String(text || '').toLowerCase();
}

/**
 * @param {object} item 快照条目
 * @param {{code?: string, place?: {lon?: number, lat?: number}}} country 所属国家
 * @returns {{label: string, lon: number, lat: number}}
 */
export function resolvePlace(item, country = {}) {
  const explicit = item?.place || {};
  const exLon = Number.isFinite(explicit.lon) ? explicit.lon : Number(item?.placeLon);
  const exLat = Number.isFinite(explicit.lat) ? explicit.lat : Number(item?.placeLat);
  if (item?.placeLon !== undefined || item?.placeLat !== undefined || explicit.lon !== undefined || explicit.lat !== undefined) {
    if (Number.isFinite(exLon) && Number.isFinite(exLat)) {
      return {
        label: String(explicit.label || explicit.name || country.place?.label || country.name || country.code || ''),
        lon: exLon,
        lat: exLat,
      };
    }
  }
  const code = String(country.code || '').toUpperCase();
  const corpus = normalise([item?.titleOriginal, item?.titleDisplay, item?.summary].filter(Boolean).join(' \n '));
  const candidates = PLACES[code] || [];
  let best = null;
  for (const entry of candidates) {
    for (const alias of entry.aliases || []) {
      const needle = normalise(alias);
      if (!needle) continue;
      if (!corpus.includes(needle)) continue;
      if (!best || needle.length > best.matchLength) best = { entry, matchLength: needle.length };
    }
  }
  if (best) return { label: best.entry.label, lon: best.entry.lon, lat: best.entry.lat };
  const capital = CAPITALS[code];
  if (capital) return { ...capital };
  if (country.place && Number.isFinite(country.place.lon) && Number.isFinite(country.place.lat)) {
    return { label: country.place.label || country.name || code, lon: country.place.lon, lat: country.place.lat };
  }
  return { label: country.name || code || '', lon: 0, lat: 0 };
}
