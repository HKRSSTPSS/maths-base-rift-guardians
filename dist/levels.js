import { mul, add, sub, div, power, root, log, factorial } from './operations.js?v=5.0.0';

const p = (lanes, shared) => ({ lanes, shared });
const q = (prompt, options, correct, zh, instruction = '選出下列算式的正確結果。') => ({ prompt, options, correct, zh, instruction });
const colors = (accent, edge, haze, tile, tile2, gold, red = '#ff526d') => ({ accent, edge, haze, tile, tile2, gold, red });

// Eight original arenas. Each has a repeating sequence of gate operations.
// flow is a balancing reference for the advance of the corruption and crowd
// density; it is deliberately independent of the currently displayed gates.
export const WORLDS = [
  {
    id: 'foundation', title: 'First Resonance', zh: '倍增起點', topic: 'Multiplication', topicZh: '連續乘法',
    art: 'v3-stage-01.webp', taglineZh: '掌握雙重傳送門的倍增力量。',
    colors: colors('#ffd48a','#d18e48','#372221','#c4a177','#67523c','#ffe3a4'),
    group: 1, period: 10, costs: [7,103,0], flow: 3150, rate: 3.18, pressure: .0121, size: 75, start: .215,
    patterns: [
      p([mul(10),mul(99),mul(3)],mul(99)), p([mul(6),mul(8),mul(12)],mul(85)),
      p([mul(16),mul(55),mul(5)],mul(65)), p([mul(8),mul(6),mul(14)],mul(99)),
      p([mul(12),mul(80),mul(2)],mul(75))
    ],
    questions: [
      q('3 × 99 = ?', ['297','299','307'],0,'3 × (100 − 1) = 300 − 3 = 297。'),
      q('7 × 10 × 99 = ?', ['693','6930','9900'],1,'先計算 7 × 10 = 70，再計算 70 × 99 = 6930。'),
      q('6 × 85 與 12 × 85', ['左方較大','兩者相等','右方較大'],2,'兩式均乘以 85，比較 6 與 12 即可。','比較兩條路線的產出量。'),
      q('4 × 16 × 65 = ?', ['4160','1040','2560'],0,'4 × 16 = 64，64 × 65 = 4160。')
    ]
  },
  {
    id: 'timing', title: 'Shifting Seconds', zh: '時序傳送門', topic: 'Changing multipliers', topicZh: '動態倍增',
    art: 'v3-stage-02.webp', taglineZh: '每五秒重新判斷最佳路線。',
    colors: colors('#8be9ff','#458fd8','#142a53','#799dc5','#314967','#def9ff'),
    group: 1, period: 5, costs: [9,85,0], flow: 400, rate: 3.4, pressure: .0132, size: 85, start: .215,
    patterns: [
      p([mul(8),mul(32),mul(2)],mul(16)), p([mul(5),mul(6),mul(13)],mul(12)),
      p([mul(14),mul(20),mul(4)],mul(20)), p([mul(17),mul(10),mul(11)],mul(16))
    ],
    questions: [
      q('8 × 16 → 5 × 12', ['減少 68','增加 68','減少 28'],0,'8 × 16 = 128，5 × 12 = 60，故減少 68。','計算運算變換前後的差額。'),
      q('5 × 12 與 13 × 12', ['左方較大','右方較大','兩者相等'],1,'相同的共振倍數下，13 大於 5，應選右方。','比較目前兩條已開啟的路線。'),
      q('14 × 20 = ?', ['240','260','280'],2,'14 × 2 × 10 = 280。'),
      q('11 × 16 改為 2 × 16', ['減少 144','增加 144','減少 9'],0,'(11 − 2) × 16 = 144。','計算每枚原始火花的產出變化。')
    ]
  },
  {
    id: 'arithmetic', title: 'Arithmetic Forge', zh: '四則運算工坊', topic: 'Arithmetic', topicZh: '加、減、乘、除',
    art: 'v3-stage-03.webp', taglineZh: '同一組火花，可因運算次序而改變。',
    colors: colors('#79edcc','#349d91','#18363b','#90bfad','#437a77','#fff0b4'),
    group: 3, period: 10, costs: [9,72,0], flow: 110, rate: 3.5, pressure: .0147, size: 85, start: .23,
    patterns: [
      p([add(5),mul(6),add(2)],mul(10)), p([div(2),add(12),mul(5)],mul(7)),
      p([mul(7),sub(1),add(9)],mul(8)), p([sub(2),mul(8),mul(4)],add(20))
    ],
    questions: [
      q('(3 + 5) × 10 = ?', ['53','80','35'],1,'先加 5 得 8，再乘以 10 得 80。'),
      q('3 × 5 + 20 = ?', ['35','75','80'],0,'先乘以 5，然後加 20，得 35。'),
      q('7 ÷ 2（向下取整）', ['4','3.5','3'],2,'7 ÷ 2 = 3.5，遊戲規則下向下取整至 3。'),
      q('(3 − 1) × 8 = ?', ['16','23','8'],0,'先減去 1，餘下 2，再乘以 8 得 16。')
    ]
  },
  {
    id: 'powers', title: 'Power Ascension', zh: '乘方聖殿', topic: 'Indices', topicZh: '指數及乘方',
    art: 'v3-stage-04.webp', taglineZh: '分辨乘以常數與整組乘方的差異。',
    colors: colors('#dbadff','#9759e2','#2b1950','#9c87c3','#5d448a','#efc8ff'),
    group: 3, period: 10, costs: [9,84,0], flow: 135, rate: 3.55, pressure: .0139, size: 95, start: .225,
    patterns: [
      p([mul(8,'2³'),power(2),add(7)],mul(6)), p([power(2),mul(9,'3²'),mul(4)],mul(5)),
      p([mul(4),mul(8,'2³'),power(3)],mul(8)), p([div(2),mul(16,'2⁴'),mul(5)],power(2))
    ],
    questions: [
      q('3 × 2³ = ?', ['24','216','18'],0,'2³ = 8；傳送門乘以 8，所以 3 × 8 = 24。'),
      q('3 枚火花通過 n²', ['6 枚','9 枚','27 枚'],1,'n 代表整組火花的數目，3² = 9。','計算乘方傳送門的產出。'),
      q('(3²)³ = ?', ['3⁵','3⁶','3⁹'],1,'冪的乘方：指數相乘，2 × 3 = 6。'),
      q('(3 × 5)² = ?', ['225','75','30'],0,'先計算 3 × 5 = 15，再計算 15² = 225。')
    ]
  },
  {
    id: 'roots', title: 'Crystal Radicals', zh: '根式晶谷', topic: 'Square roots and powers', topicZh: '開方及乘方',
    art: 'v3-stage-05.webp', taglineZh: '在乘方與開方之間尋找平衡。',
    colors: colors('#a7f4ff','#56bdda','#18364b','#aed5df','#58869c','#e6ffff'),
    group: 4, period: 8, costs: [12,88,0], flow: 160, rate: 3.65, pressure: .0138, size: 105, start: .23,
    patterns: [
      p([power(2),mul(6),add(9)],mul(4)), p([mul(8,'2³'),root,mul(7)],power(2)),
      p([root,power(2),add(20)],mul(8)), p([mul(5),mul(9,'3²'),div(2)],root)
    ],
    questions: [
      q('√64 = ?', ['±8','8','32'],1,'根號 √ 表示非負平方根，因此 √64 = 8。'),
      q('√(4²) = ?', ['16','8','4'],2,'4² = 16，而 √16 = 4。'),
      q('√20（向下取整）', ['4','5','10'],0,'4² < 20 < 5²，所以向下取整後為 4。'),
      q('(4 × 7)² = ?', ['196','784','112'],1,'4 × 7 = 28，28² = 784。')
    ]
  },
  {
    id: 'logarithms', title: 'Logarithmic Observatory', zh: '對數觀測台', topic: 'Logarithms', topicZh: '對數',
    art: 'v3-stage-06.webp', taglineZh: '運用指數與對數的互逆關係。',
    colors: colors('#a1b7ff','#6476e0','#22284f','#8792ce','#495689','#dfd7ff'),
    group: 4, period: 10, costs: [12,96,0], flow: 250, rate: 3.7, pressure: .0133, size: 115, start: .225,
    patterns: [
      p([mul(6,'log₂64'),power(2),mul(3,'log₁₀1000')],mul(12)), p([log(2),mul(8),add(20)],mul(16)),
      p([mul(10),mul(16,'2⁴'),power(3)],log(2)), p([log(10),mul(7,'log₂128'),mul(12)],mul(8))
    ],
    questions: [
      q('log₂ 64 = ?', ['6','32','8'],0,'2⁶ = 64，故 log₂ 64 = 6。'),
      q('log₁₀ 1000 = ?', ['10','3','100'],1,'10³ = 1000，故 log₁₀ 1000 = 3。'),
      q('log₂ 20（向下取整）', ['5','10','4'],2,'2⁴ = 16，2⁵ = 32，所以 4 < log₂ 20 < 5。'),
      q('4 × log₂ 128 = ?', ['28','512','32'],0,'2⁷ = 128，故 4 × 7 = 28。')
    ]
  },
  {
    id: 'factorials', title: 'Factorial Vault', zh: '階乘試煉', topic: 'Factorials', topicZh: '階乘',
    art: 'v3-stage-07.webp', taglineZh: '掌握階乘的急速增長及運算上限。',
    colors: colors('#ffde8d','#e8a54c','#44301e','#d9b580','#8a6140','#fff0bb'),
    group: 3, period: 8, costs: [9,81,0], flow: 150, rate: 3.75, pressure: .0141, size: 118, start: .22,
    patterns: [
      p([mul(6,'3!'),mul(24,'4!'),add(7)],mul(8)), p([mul(5),mul(6),factorial],mul(10)),
      p([mul(2,'2!'),div(2),factorial],mul(6)), p([mul(5),mul(24,'4!'),add(2)],power(2)),
      p([mul(6,'3!'),mul(6),factorial],mul(12))
    ],
    questions: [
      q('4! = ?', ['16','10','24'],2,'4! = 4 × 3 × 2 × 1 = 24。'),
      q('3 × 4! = ?', ['72','12','5040'],0,'先計算 4! = 24，再乘以 3。這不等於 (3 × 4)!。'),
      q('5 枚火花通過 n!', ['25 枚','120 枚','60 枚'],1,'5! = 5 × 4 × 3 × 2 × 1 = 120。','計算整組火花經階乘後的數量。'),
      q('6! ÷ 5! = ?', ['1','5','6'],2,'6! = 6 × 5!，因此相除得 6。')
    ]
  },
  {
    id: 'finale', title: 'Ultimate Convergence', zh: '終極運算之門', topic: 'Mixed operations', topicZh: '綜合運算',
    art: 'v3-stage-08.webp', taglineZh: '五秒一變，綜合運用所有數學知識。',
    colors: colors('#c4f0ff','#6b9dee','#26264e','#aab9d3','#596589','#ffe3a9'),
    group: 4, period: 5, costs: [16,72,0], flow: 290, rate: 3.85, pressure: .0124, size: 125, start: .205,
    patterns: [
      p([mul(16,'2⁴'),power(2),mul(6,'3!')],mul(6)), p([log(2),mul(24,'4!'),factorial],mul(4)),
      p([power(2),mul(6,'log₂64'),mul(5)],power(2)), p([div(2),mul(9,'3²'),add(18)],mul(8)),
      p([mul(5),root,mul(5,'log₂32')],log(2)), p([mul(24,'4!'),mul(16),factorial],mul(10))
    ],
    questions: [
      q('4 × 2⁴ × 6 = ?', ['384','96','144'],0,'2⁴ = 16，先得 4 × 16 = 64，再乘以 6 = 384。'),
      q('(4!) × log₂ 16 = ?', ['28','96','384'],1,'4! = 24，而 log₂ 16 = 4，兩者相乘得 96。'),
      q('√(3² × 4²) = ?', ['7','144','12'],2,'3² × 4² = 9 × 16 = 144，√144 = 12。'),
      q('8 枚：先 n²，再 log₂ n', ['6 枚','16 枚','64 枚'],0,'8² = 64；2⁶ = 64，所以 log₂ 64 = 6。','按兩道傳送門的先後次序計算。')
    ]
  }
];
