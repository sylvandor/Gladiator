import {tables} from './index.js';

const section = (id, title, body, keywords = []) => ({id, title, body, keywords});

export const RULES_REFERENCE = {
  baseline: '1981 Avalon Hill Gladiator rules plus official Question Box errata',
  sections: [
    section(
      'sequence',
      'Sequence of Play (4)',
      'Each turn has eight phases. At the start of a turn, each player secretly writes movement orders for all eight phases (4.2). Each phase then runs movement, recovery from stun, net attacks, and combat. After phase 8 the next turn begins. Unused phases need not be crossed out in advance (errata 6.1).',
      ['turn', 'phase', 'plot'],
    ),
    section(
      'actions',
      'Actions (6)',
      'One standard action is written each movement phase: Forward, Backward, the four sidesteps, Charge, Pause, Stumble, Recover, Kneel, or Roll. Special actions may be added when the matrix allows them: Quick Move, left or right turns, kicks, and Retiarius net actions. Charge allows no specials. Quick Move cannot combine with Charge, Kneel, or Pause, and cannot be used more than once (errata 6.4). Illegal orders become no movement after acceptance (6.6). The Action guide lists each control with its 1981 notation.',
      ['forward', 'charge', 'quick', 'kneel', 'roll', 'sidestep'],
    ),
    section(
      'action-guide',
      'Action guide',
      'Each movement control is listed with a plain-English name, what it does, and the original 1981 notation. Kick and lay-net directions follow the same facing numbers the engine uses: kick 1 is front and continues clockwise, while lay-net 1 is front-left, 2 is front, and 3 is front-right.',
      ['sidestep', 'kick', 'lay net', 'quick move', 'kneel', 'roll', '1981 notation', 'SFL', 'K1', 'LN1'],
    ),
    section(
      'collisions',
      'Movement Collisions (7)',
      'Two gladiators cannot occupy the same hex. A collision also occurs when they swap hexes, or when a mover enters a hex the other started and ended in. Impact Factor is a die plus DRMs; the higher IF is the attacker. The loser vacates. Collision stun uses the Wound & Stun table. If both moved and ended in the same hex, neither receives positional advantage (errata 7.5). The loser’s stumble check is immediate, but the stumble takes effect next phase (errata 7.53). A collision with a prone non-rolling opponent forces surrender (7.4).',
      ['impact', 'stumble', 'push'],
    ),
    section(
      'combat',
      'Combat (8)',
      'A gladiator may attack an opponent in the three-hex combat front. If only one fighter has the other in frontage, the other must rotate and gets no positional bonus (8.12). Available CFs are allocated to attack and defense. No more than half the CFs, rounded down, may attack one body area. Attacks resolve by the Attack Sequence Chart, up to five per phase. CRT column is attacker CF minus defense CF, clamped with dice adjustments outside 0–5 (8.51 / 8.52).',
      ['allocation', 'frontage', 'positional'],
    ),
    section(
      'crt',
      'Combat Results Table (8.5–8.6)',
      'Roll three dice on the CRT. M is a bad miss and cancels remaining attacks. S and S* hit the shield, or become P if there is no shield. P and P* are weapon parries, or hits if the needed weapon or shield is missing. H is a body hit; H+# adds that number to the wound dice. A modified roll of 19 is H+8, 20 is H+9, and so on.',
      ['miss', 'shield', 'parry', 'hit'],
    ),
    section(
      'hit-location',
      'Hit Location (3.5 / 8.3)',
      'The attacker names one body area for each attack: 1 Head, 2 Chest, 3 Groin, 4 Arms, 5 Legs. Defense CFs are written against those same areas. Wound boxes, armor, and Critical Hit rows all use this numbering. Thrown weapons also name a body area (12.52).',
      ['head', 'chest', 'groin', 'arms', 'legs'],
    ),
    section(
      'wounds',
      'Wounds and Critical Hits (9)',
      'A body hit rolls three dice, adds the H number, and consults the Wound & Stun table. Complete armor subtracts A −8, B −6, or C −3. Partial armor protects only if 2d6 is less than or equal to the armor number (9.22). Wounds are checked from W downward; filling an area kills. Critical Hits look up 2d6 + max(0, wounds − 1) on the area row. Results include extra wounds, stun, drops, mortal wounds, and instant kills.',
      ['armor', 'critical', 'kill'],
    ),
    section(
      'stun',
      'Stun and Recovery (11)',
      'Each stun factor temporarily reduces CF by one without changing the CF display. Stun that brings available CF to 0 or less causes unconsciousness and prone. After movement, a stunned gladiator may recover: CON − (die − 1) stun factors, never more than the stun present at the start of the phase.',
      ['unconscious', 'recovery'],
    ),
    section(
      'equipment',
      'Shields, Weapons, Recovery, and Kicks (10–12)',
      'Shields start with 17 damage points. S or S* checks 3d6 + ST + CF, plus 1 for S*, against the rightmost unchecked box. S* can drop the shield; P or P* can drop the weapon. Dropped items scatter within five hexes. Recovery rolls a die plus DRMs; 0 or less succeeds. A kick uses die minus written actions and misses on 0 or less.',
      ['drop', 'throw', 'recover', 'kick'],
    ),
    section(
      'retiarius',
      'Retiarius: Net and Trident (17–18)',
      'The Retiarius is a medium gladiator with net and trident and no starting shield. Toss costs 6 CF, swing 4, lay 2. Net attacks use CRT column 0 with special results: H on a toss ensnares. Escape is 3d6 − Net Free ≤ 6. A failed escape lets the Retiarius try to drag prone on 19+. While the net is held, trident attack CFs are halved; defense is not halved (errata 18.3). A P* trident attack can break on 2d6 + opponent ST ≥ 12.',
      ['net', 'trident', 'ensnare', 'toss', 'swing'],
    ),
    section(
      'missus',
      'Moment of Truth and Missus (19)',
      'A helpless prone gladiator in an adjacent armed opponent’s combat front appeals to the crowd. Net CF is match attack CFs minus defense CFs. If that net is 0 or less, the result is automatically Down. Otherwise a die is read on the Missus Chart. Down kills; Up grants Missus and the gladiator leaves alive. If another enemy remains, the victor may dispatch instead of allowing the appeal (19.24).',
      ['crowd', 'appeal', 'dispatch', 'pollice'],
    ),
    section(
      'campaign',
      'Campaign Game (21–22)',
      'Experience survivors earn floor((attack CF − defense CF) / 3), never negative, plus Missus, kill, and slow or fast kill bonuses. Printed purchases: Training 25, Agility 35, Strength 35, Constitution 50, wound factors 50. Healing rolls 2d6 minus wounds in each wounded area; 1 or less permanently lowers a rating. Experience victory is ten wins with the same character. Owning starts five gladiators and 10,000 sesterces, with pairing, armament choice, mandatory bets, auctions, and financial victory.',
      ['experience', 'sesterces', 'stable', 'healing'],
    ),
    section(
      'errata',
      'Official Errata',
      'The General Question Box errata used by this game: 6.1 delete the last sentence; 6.3 stumble fall check after notation and before execution; 6.4 Quick Move cannot be used more than once; 7.5 both movers in the same hex get no positional modifiers; 7.53 collision stumble takes effect next phase; 18.3 trident combat factors are not halved for defensive purposes while the net is held. Fan Colosseum revisions are reference only and do not change 1981 play.',
      ['question box', '6.4', '7.53', '18.3'],
    ),
  ],
};

export const findRulesSection = (id) =>
  RULES_REFERENCE.sections.find((entry) => entry.id === id) ?? null;

export const searchRulesReference = (query) => {
  const needle = String(query ?? '').trim().toLowerCase();
  if (!needle) {
    return RULES_REFERENCE.sections;
  }
  return RULES_REFERENCE.sections.filter((entry) => {
    const haystack = [entry.id, entry.title, entry.body, ...(entry.keywords ?? [])]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
};

export const rulesReferenceTables = () => ({
  actions: {
    rows: Object.entries(tables.movement.standardActions).map(([code, action]) => ({
      code,
      name: action.name,
      specialAllowed: action.specialAllowed,
    })),
  },
  crt: tables.crt,
  hitLocation: [1, 2, 3, 4, 5].map((id) => ({
    id,
    name: tables.criticalHits.areaNames[String(id)],
  })),
  wounds: tables.woundsAndStun,
  retiarius: {
    netCosts: {toss: 6, swing: 4, lay: 2},
    escape: '3d6 − Net Free ≤ 6',
    drag: '3d6 + ST + CF ≥ 19',
  },
  missus: tables.missus,
  campaign: tables.campaign,
});
