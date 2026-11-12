// Malkara Emlak — tahta ve kart verileri
// Fiyatlar klasik kurallarla aynı oranda, TL (x100)
(function (root) {
  const K = 100;

  const GROUPS = {
    brown:     { name: 'Kahverengi', color: '#8B4513', house: 50 * K },
    lightblue: { name: 'Açık Mavi',  color: '#7FD3F7', house: 50 * K },
    pink:      { name: 'Pembe',      color: '#E0479E', house: 100 * K },
    orange:    { name: 'Turuncu',    color: '#F7941D', house: 100 * K },
    red:       { name: 'Kırmızı',    color: '#ED1B24', house: 150 * K },
    yellow:    { name: 'Sarı',       color: '#FEF200', house: 150 * K },
    green:     { name: 'Yeşil',      color: '#1FB25A', house: 200 * K },
    darkblue:  { name: 'Lacivert',   color: '#0072BB', house: 200 * K },
  };

  const r = (arr) => arr.map((x) => x * K);
  const S = (name, short, group, price, rent) => ({ type: 'street', name, short, group, price: price * K, rent: r(rent) });

  const BOARD = [
    { type: 'go', name: 'BAŞLANGIÇ', short: 'BAŞLA' },
    S('Yörük Köyü', 'Yörük', 'brown', 60, [2, 10, 30, 90, 160, 250]),
    { type: 'cc', name: 'Kamu Fonu', short: 'Kamu Fonu' },
    S('Kuyucu Köyü', 'Kuyucu', 'brown', 60, [4, 20, 60, 180, 320, 450]),
    { type: 'tax', name: 'Gelir Vergisi', short: 'Vergi', amount: 200 * K },
    { type: 'rail', name: 'Malkara Otogarı', short: 'Otogar', price: 200 * K },
    S('Ballı', 'Ballı', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
    { type: 'chance', name: 'Şans', short: 'Şans' },
    S('Kermeyan', 'Kermeyan', 'lightblue', 100, [6, 30, 90, 270, 400, 550]),
    S('Karamurat', 'Karamurat', 'lightblue', 120, [8, 40, 100, 300, 450, 600]),
    { type: 'jail', name: 'Malkara Karakolu (Ziyaret)', short: 'Karakol' },
    S('Sağlamtaş', 'Sağlamtaş', 'pink', 140, [10, 50, 150, 450, 625, 750]),
    { type: 'util', name: 'Elektrik İdaresi', short: 'Elektrik', price: 150 * K },
    S('Balabancık', 'Balabancık', 'pink', 140, [10, 50, 150, 450, 625, 750]),
    S('Kozyörük', 'Kozyörük', 'pink', 160, [12, 60, 180, 500, 700, 900]),
    { type: 'rail', name: 'Keşan Yolu', short: 'Keşan Y.', price: 200 * K },
    S('Çavuşköy', 'Çavuşköy', 'orange', 180, [14, 70, 200, 550, 750, 950]),
    { type: 'cc', name: 'Kamu Fonu', short: 'Kamu Fonu' },
    S('Ahmetpaşa', 'Ahmetpaşa', 'orange', 180, [14, 70, 200, 550, 750, 950]),
    S('Hasköy', 'Hasköy', 'orange', 200, [16, 80, 220, 600, 800, 1000]),
    { type: 'parking', name: 'Çay Bahçesi', short: 'Çay Bahç.' },
    S('Eleler Mahallesi', 'Eleler', 'red', 220, [18, 90, 250, 700, 875, 1050]),
    { type: 'chance', name: 'Şans', short: 'Şans' },
    S('Çamlık Mahallesi', 'Çamlık', 'red', 220, [18, 90, 250, 700, 875, 1050]),
    S('Hüsmenağa Mahallesi', 'Hüsmenağa', 'red', 240, [20, 100, 300, 750, 925, 1100]),
    { type: 'rail', name: 'Tekirdağ Yolu', short: 'Tekirdağ Y.', price: 200 * K },
    S('Hürriyet Mahallesi', 'Hürriyet', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
    S('Cumhuriyet Mahallesi', 'Cumhuriyet', 'yellow', 260, [22, 110, 330, 800, 975, 1150]),
    { type: 'util', name: 'Malkara Su İdaresi', short: 'Su İdaresi', price: 150 * K },
    S('Hacıevhat Mahallesi', 'Hacıevhat', 'yellow', 280, [24, 120, 360, 850, 1025, 1200]),
    { type: 'gotojail', name: 'Karakola Git', short: 'Karakola Git' },
    S('Yeni Mahalle', 'Yeni Mah.', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
    S('Camiatik Mahallesi', 'Camiatik', 'green', 300, [26, 130, 390, 900, 1100, 1275]),
    { type: 'cc', name: 'Kamu Fonu', short: 'Kamu Fonu' },
    S('Gazibey Mahallesi', 'Gazibey', 'green', 320, [28, 150, 450, 1000, 1200, 1400]),
    { type: 'rail', name: 'Şarköy Yolu', short: 'Şarköy Y.', price: 200 * K },
    { type: 'chance', name: 'Şans', short: 'Şans' },
    S('Malkara Çarşı', 'Çarşı', 'darkblue', 350, [35, 175, 500, 1100, 1300, 1500]),
    { type: 'tax', name: 'Lüks Vergisi', short: 'Lüks Verg.', amount: 100 * K },
    S('Belediye Meydanı', 'Meydan', 'darkblue', 400, [50, 200, 600, 1400, 1700, 2000]),
  ];

  // Kart efektleri
  // move: kareye git (başlangıçtan geçerse maaş) | money: +/- | back: geri git
  // nearest: 'rail' | 'util' | jail | goojf | repairs | each: herkese öde/herkesten al
  const CHANCE = [
    { text: 'BAŞLANGIÇ karesine ilerle. Maaşını al!', fx: 'move', to: 0 },
    { text: 'Hüsmenağa Mahallesi\'ne ilerle.', fx: 'move', to: 24 },
    { text: 'Sağlamtaş\'a ilerle.', fx: 'move', to: 11 },
    { text: 'En yakın idareye (Su/Elektrik) ilerle. Sahibi varsa zarın 10 katını öde.', fx: 'nearest', kind: 'util' },
    { text: 'En yakın yola/otogara ilerle. Sahibi varsa kiranın 2 katını öde.', fx: 'nearest', kind: 'rail' },
    { text: 'En yakın yola/otogara ilerle. Sahibi varsa kiranın 2 katını öde.', fx: 'nearest', kind: 'rail' },
    { text: 'Malkara peynirin fuarda birinci oldu! ₺5.000 kazandın.', fx: 'money', amount: 50 * K },
    { text: 'Karakoldan Ücretsiz Çıkış kartı. Saklayabilirsin.', fx: 'goojf' },
    { text: '3 kare geri git.', fx: 'back', n: 3 },
    { text: 'Doğruca karakola git! Başlangıçtan geçme, maaş alma.', fx: 'jail' },
    { text: 'Evlerine tadilat lazım: Ev başına ₺2.500, otel başına ₺10.000 öde.', fx: 'repairs', house: 25 * K, hotel: 100 * K },
    { text: 'Çarşıda hız yaptın, ceza ₺1.500.', fx: 'money', amount: -15 * K },
    { text: 'Malkara Otogarı\'na git.', fx: 'move', to: 5 },
    { text: 'Belediye Meydanı\'na yürü.', fx: 'move', to: 39 },
    { text: 'Köy derneği başkanı seçildin, herkese ₺5.000 dağıt.', fx: 'each', amount: -50 * K },
    { text: 'Tarla kredin vadesi doldu, ₺15.000 al.', fx: 'money', amount: 150 * K },
  ];

  const CC = [
    { text: 'BAŞLANGIÇ karesine ilerle. Maaşını al!', fx: 'move', to: 0 },
    { text: 'Banka hata yaptı, lehine ₺20.000!', fx: 'money', amount: 200 * K },
    { text: 'Doktor masrafı ₺5.000.', fx: 'money', amount: -50 * K },
    { text: 'Ayçiçeği hasadını sattın, ₺5.000 kazandın.', fx: 'money', amount: 50 * K },
    { text: 'Karakoldan Ücretsiz Çıkış kartı. Saklayabilirsin.', fx: 'goojf' },
    { text: 'Doğruca karakola git! Başlangıçtan geçme, maaş alma.', fx: 'jail' },
    { text: 'Bayram harçlıkları toplandı, ₺10.000 al.', fx: 'money', amount: 100 * K },
    { text: 'Vergi iaden geldi, ₺2.000 al.', fx: 'money', amount: 20 * K },
    { text: 'Bugün doğum günün! Herkesten ₺1.000 al.', fx: 'each', amount: 10 * K },
    { text: 'Hayat sigortan ödeme yaptı, ₺10.000 al.', fx: 'money', amount: 100 * K },
    { text: 'Hastane masrafı ₺10.000.', fx: 'money', amount: -100 * K },
    { text: 'Okul masrafı ₺5.000.', fx: 'money', amount: -50 * K },
    { text: 'Düğünde davul çaldın, ₺2.500 bahşiş aldın.', fx: 'money', amount: 25 * K },
    { text: 'Yol yapımına katkı: Ev başına ₺4.000, otel başına ₺11.500 öde.', fx: 'repairs', house: 40 * K, hotel: 115 * K },
    { text: 'Malkara güzellik yarışmasında ikinci oldun, ₺1.000 al.', fx: 'money', amount: 10 * K },
    { text: 'Dedenden miras kaldı, ₺10.000 al.', fx: 'money', amount: 100 * K },
  ];

  const CONFIG = {
    K,
    startMoney: 1500 * K,
    salary: 200 * K,
    jailFine: 50 * K,
    houses: 32,
    hotels: 12,
    maxPlayers: 6,
  };

  const TOKENS = ['🚗', '🚜', '🧀', '🐄', '🏍️', '🐓'];
  const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fdd835', '#8e24aa', '#fb8c00'];

  root.MD = { GROUPS, BOARD, CHANCE, CC, CONFIG, TOKENS, COLORS };
})(typeof window !== 'undefined' ? window : globalThis);
