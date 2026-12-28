# Gladiator rules specification

This document is a paraphrased technical specification for implementing Avalon Hill *Gladiator* (1981). It is not a verbatim copy of the printed rulebook. Section numbers follow the 1981 rules. Canonical table values live in `src/data/*.json`. Display values read from the 1981 log sheet are recorded at the end.

## Settled design decisions

1. **Stack.** The app is a static Vite + Sass + Vitest project. Production output stays in `dist/` so Netlify auto-deploy, and a later Cloudflare Pages move, can publish the same folder.
2. **Rules baseline.** Implement the original 1981 Avalon Hill rules plus the six official errata items from *The General* Question Box. Fan revisions such as the Colosseum Edition are reference only.
3. **Play modes.** Support local hotseat (pass-the-device) and solo play against an AI opponent. Solo AI is local game-logic only, with zero paid LLM APIs. Until M10 the shipped game remains static, with no backend.
4. **Scope order.** Build the Basic Game (1v1) first, then the Advanced Game (Retiarius, Moment of Truth, 3–4 players and teams), then the Campaign Game.
5. **Architecture.** Keep a pure, serializable state-and-reducer rules engine with seeded-dice Vitest unit tests. The engine has zero DOM, canvas, or browser dependencies so the same code can run in the browser, in tests, and later on an M10 online-multiplayer backend. Canvas and UI stay layered on top of that engine.
6. **Owning-campaign betting elimination.** The printed 22.x rules do not say what happens when a paired owner is eliminated during betting. Implementation decision: cancel that pairing and release every wager on it without charging anyone. If the campaign then ends under 22.8, end it. Otherwise return to pairing so the remaining owners roll again under 22.3.
7. **Recovery item choice (12.6).** Printed 12.6 lets a gladiator recover a reachable dropped item and does not say which item is taken when more than one is in reach. Implementation decision: the recovering player chooses the item. The choice is stored with the phase plot and survives undo, save/load, and online play. If no item is chosen, recovery keeps the previous automatic pick. The AI prefers an item that restores missing equipment, then its own dropped gear, then the closer item.
8. **Prone facing after a collision (7.51 / 15.1).** Printed 7.51 places the opposing gladiators facing each other before combat. Printed 15.1 then sets prone facing from that placement facing: last backward movement, including collision pushback, keeps the placement front hexside toward the opponent; last forward movement faces the placement rear hexside. If the gladiator did not move, facing stays as placed by 7.51.
9. **Campaign kill from a later severed-artery bleed (21.25).** Printed 21.25 scores a fast kill only when the first successful wound-producing attack causes the kill or Moment of Truth. A later bleed is not that attack. If the bleed is the killing wound and the area still has only one wounding attack, the kill is recorded with no fast-kill or slow-kill bonus. Two or more wounding attacks still classify as a slow kill.
10. **Converted 20.5 DRM after later cancelled attacks.** Printed 20.5 lets an outsider add positional advantage as a DRM to one attack against the single gladiator, the defender attacked by more than one gladiator. The printed rule does not say what happens if another attacker's pending attacks are later cancelled. Implementation decision: once conversion has reduced the outsider's attack CF against that single gladiator, the converted DRM stays on the marked attack against that same defender. The converted bonus does not apply against a different defender who has only one attacker.

## Contents (1981)

1. Introduction  
**Basic Game**  
2. Game Components (2.1–2.7)  
3. Gladiator Log Sheet (3.1–3.15)  
4. Sequence of Play (4.1–4.37)  
5. Facing (5.1–5.2)  
6. Movement (6.1–6.7)  
7. Movement Collisions (7.1–7.53)  
8. Combat (8.1–8.6)  
9. Wounds (9.1–9.51)  
10. Shield Damage (10.1–10.33)  
11. Stun (11.1–11.52)  
12. Shield & Weapon Loss (12.1–12.72)  
13. Kneeling (13.1–13.3)  
14. Stumble (14.1–14.6)  
15. Prone (15.1–15.7)  
16. Endurance (16.1–16.4)  
**Advanced Game**  
17. Use of the Net (17.1–17.9)  
18. Use of the Trident (18.1–18.7)  
19. The Moment of Truth (19.1–19.24)  
20. Team Combat (20.1–20.7)  
**Campaign Game**  
21. Experience (21.1–21.6)  
22. Owning Gladiators (22.1–22.8)

## 1. Introduction

The game simulates gladiatorial combat in ancient Rome. Two or more players each control one gladiator, or a team. Play is organized in three levels: Basic, Advanced, and Campaign.

## 2. Game Components

- The mapboard is a hex grid for the arena floor. The printed map is only part of the arena (see 6.7).
- Counters stand upright so facing is visible. Types 1–3 are heavily armored, 4–6 medium, 7–9 light, and 10–12 Retiarius. Extra markers cover prone, kneeling, dropped weapons or shields, and similar states.
- The game also includes a log pad, the rulebook, and three six-sided dice (two white, one colored). The colored die distinguishes some rolls.
- Counters 1–9 are the sword-and-shield types used in the Basic Game. The Retiarius belongs to the Advanced Game.

## 3. Gladiator Log Sheet

Each gladiator has a log sheet:

- 3.1 Name, 3.2 Type (light / medium / heavy / Retiarius), 3.3 ID number, 3.4 Move (movement allowance in phases per turn).
- Move allowance by type: Light = 6 phases per turn; Medium = 5; Heavy = 4. A Retiarius is a medium gladiator (3.2, 17.1) and therefore moves 5 phases per turn.
- 3.5 Body areas: 1 Head, 2 Chest, 3 Groin, 4 Arms, 5 Legs.
- 3.6 Armor is rolled on the armor table for the gladiator's type. Armor codes are a letter (A, B, C) plus an optional number, or no armor. A letter with no number means complete coverage. A number is the partial-armor threshold (see 9.22). Shield size is Small or Large. The Retiarius uses the Medium armor table and never receives a starting shield (3.6, 17.1). The opponent of a Retiarius is always equipped with a small shield.
- 3.7 Physical characteristics come from the Physical Characteristics Chart (two dice, indexed by first die then second die):
  - TR Training, ST Strength, AG Agility, CON Constitution, W Wound Factors, CF Combat Factor, NF Net Defense Factor.
  - **CF = TR + ST + AG**. **NF = TR + AG**.
  - Some ratings are negative.
- 3.8 Body Area Wounds Record: wounds per area. The maximum wounds an area can absorb equals the W factor. Excess boxes at the top of each half are shaded before play. The bottom half holds negative CF modifiers applied as injuries accumulate (9.31).
- 3.9 Combat Factor track: current CF, reduced by wounds and stun.
- 3.10 Stun: temporary CF loss.
- 3.11 Net Free: Retiarius only; remaining CF available for net actions (17.35).
- 3.12 Net Loss: enemy CF spent trying to escape a net (17.35).
- 3.13 Shield Status: all except the Retiarius start with a large or small shield. Boxes track shield hits (S) and partial damage (P).
- 3.14 Attack & Defense Allocations: CF allocated to attack and defense in each of the ten boxes, one per sub-phase.
- 3.15 Turn & Phase Plot Record: written movement orders, 8 phases per turn.

### Armor tables (die roll → body areas 1–5, shield)

Light:

| roll | 1 Head | 2 Chest | 3 Groin | 4 Arms | 5 Legs | Shield |
|---|---|---|---|---|---|---|
| 1 | A5 | – | – | – | – | Small |
| 2 | C6 | – | – | – | – | Small |
| 3 | – | – | C | – | – | Large |
| 4 | – | – | – | – | – | Small |
| 5 | – | – | – | – | – | Small |
| 6 | A7 | – | C | – | – | Small |

Medium (also used by the Retiarius, who never receives a starting shield):

| roll | 1 | 2 | 3 | 4 | 5 | Shield |
|---|---|---|---|---|---|---|
| 1 | A7 | C | C | C8 | C8 | Large |
| 2 | A8 | B7 | – | B7 | A6 | Large |
| 3 | A | – | C | C8 | A7 | Large |
| 4 | A | – | C | C | C8 | Large |
| 5 | A | C6 | – | C7 | B7 | Large |
| 6 | A | B8 | – | B7 | A7 | Large |

Heavy:

| roll | 1 | 2 | 3 | 4 | 5 | Shield |
|---|---|---|---|---|---|---|
| 1 | A7 | B8 | C | B7 | B7 | Large |
| 2 | A | B8 | C | B7 | B7 | Large |
| 3 | A | B7 | C | B7 | A8 | Large |
| 4 | A | B7 | A5 | B7 | A7 | Large |
| 5 | A | B7 | C | B7 | A7 | Large |
| 6 | A | C7 | C | B7 | A7 | Large |

### Physical Characteristics Chart

Rows are the first die, columns the second die. Each cell is TR / ST / AG / CON / W.

| 1st\2nd | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| 1 | 8,-2,4,4,11 | 7,1,3,3,12 | 9,0,1,3,9 | 8,0,1,4,11 | 8,1,0,4,10 | 7,-1,4,3,12 |
| 2 | 9,0,2,3,9 | 9,2,-1,2,10 | 10,1,-1,2,13 | 8,3,0,5,11 | 9,2,0,6,9 | 11,0,0,4,9 |
| 3 | 8,1,2,3,10 | 9,3,-1,4,14 | 11,-2,1,3,12 | 7,0,3,3,11 | 11,1,0,4,10 | 8,4,-1,2,9 |
| 4 | 10,3,-1,4,11 | 12,-2,1,1,13 | 10,3,-2,4,12 | 7,2,1,3,11 | 10,-1,1,4,10 | 13,1,0,2,13 |
| 5 | 10,2,-2,5,10 | 13,0,0,3,10 | 12,1,0,3,9 | 9,3,-1,4,9 | 11,0,1,3,12 | 10,0,3,2,15 |
| 6 | 12,-1,1,2,14 | 12,1,0,3,9 | 8,5,-2,5,10 | 10,-1,2,4,14 | 12,2,-3,3,13 | 7,5,1,4,13 |

## 4. Sequence of Play

Setup: after the log sheets are filled out, place the gladiators in the center of the map area, facing each other, and four hexes apart (printed section 4). Hex distance 4 leaves three empty hexes between the two counters. The 1981 rules do not print unique 3–4 player starting hexes; those layouts keep nearest pairs four hexes apart in the center, each facing the nearest opponent.

4.1 The game is played in turns. Each turn has eight phases. Each phase consists of movement, then combat.

4.2 Turn Plot: at the start of a turn, each player secretly writes movement orders for all eight phases. If a gladiator falls prone mid-turn and later must write KN or RO (15.7), hotseat play pauses so that player can rewrite the current phase.

Each phase, in order:

- 4.31 Phase Plot Step: each player writes the movement order for the current phase. Errata 6.3: the stumble check happens after movement notation but before execution.
- 4.32 Movement Step: orders are revealed and executed simultaneously. Moving one gladiator at a time is allowed to reduce confusion, but collisions are still resolved. Sub-steps: 4.321 Weapon/Shield Recovery; 4.322 Kicking; 4.33 Collision Resolution.
- 4.34 Recovery from Stun: a stunned gladiator may try to remove stun factors (11.5).
- 4.35 Net Attacks: a Retiarius resolves net attacks (Advanced).
- 4.36 Combat Resolution Step: 4.361 determine total CFs; 4.362 allocate CFs to attack and defense; 4.363 determine attack sequence and resolve attacks; 4.37 record results. Then the next phase begins, or the next turn (back to 4.2) after phase 8.

## 5. Facing

- 5.1 The front of a gladiator counter shows the man's face. This front must always face a single hexside of the occupied hex, not a hex corner. If facing is ambiguous, the opposing player determines the correct facing. Setup still places the gladiators facing each other (section 4).
- 5.2 Frontage: the three hexes adjacent to the front hexside, not including the occupied hex, are the combat front (one-hex range). Frontage extends for the Retiarius net and trident. The printed diagram shows sword range (the adjacent front three hexes), two-hex range, and three-hex range.

## 6. Movement

- 6.1 Turn Plot: each gladiator may move in a limited number of phases per turn. **Errata 6.1:** delete the last sentence of the printed Turn Plot rule, so unused phases need not be crossed out in advance.
- 6.2 Phase Plot: secret orders per phase. Orders are revealed simultaneously.
- 6.3 Standard actions (one standard action per movement phase; special actions may be added):
  - **F** Forward: one hex directly forward.
  - **B** Backwards: one hex directly back, facing unchanged.
  - **SFL** Sidestep Forward Left; **SFR** Sidestep Forward Right; **SBL** Sidestep Backwards Left; **SBR** Sidestep Backwards Right: one hex diagonally, facing unchanged.
  - **C** Charge: advance directly forward three hexes. No special actions are allowed with a charge.
  - **X** Pause: hold position. A pause counts against the movement allowance because special actions other than (Q) may still be used with it.
  - **S** Stumble: the gladiator must take a standard action next movement phase even if not normally able to move then (see 14.2). During a stumble phase the gladiator remains in the present hex, and the only special action allowed is one turn (L) or (R). **Errata 6.3:** the fall-prone check is made after movement notation but before execution, and a fall supersedes the marked move.
  - **R** Recover Weapon/Shield: deliberate and slow, from the current or an adjacent hex. No special action is allowed except turning (L) or (R).
  - **KN** Kneeling: place a kneeling counter. Cannot combine with (Q). Must be made before a prone gladiator can regain his feet. A kneeling gladiator may perform any move except RO (13.1). Plotting KN again while already kneeling stands the gladiator.
  - **RO** Roll: a prone gladiator rolls one hex, or two with (Q). Direction is written as RO-FL, RO-FR, RO-BL, or RO-BR. The gladiator must end prone. A roll is not a turn.
- 6.4 Special actions (added to a standard action unless prohibited):
  - **(Q) Quick Move**: increase the standard action's movement by one hex, traveling two hexes in a given direction. Cannot combine with C, KN, or X. **Errata 6.4: add "or used more than once."**
  - **(L) Left Turn** / **(R) Right Turn**: rotate one hexside. May occur before or after the standard move; the player notes the order. If the gladiator rotates before moving, the move uses the new facing.
  - **(TN) Toss Net**, **(LN#) Lay Net**, **(SN) Swing Net**, **(RN) Repel Net**: Advanced, Retiarius (section 17). Lay Net is placed in one of the three adjacent combat-front hexes prior to any movement that phase (6.4).
  - **(K#) Kicking**: kick a dropped shield or weapon away (12.7). Cannot combine with any backward standard action.
- 6.5 Reaction time: optional ten-second limit for writing phase orders.
- 6.6 Illegal moves: an illegal order is replaced by both players and revealed again. After acceptance, illegal orders are treated as no movement.
- 6.7 Map edges: the map is only part of the arena. If gladiators are about to move off any map edge, shift all gladiators back toward the center by an equal number of hexes, preserving relative positions and facings. Dropped weapons and shields are not shifted and may leave the printed map. No map edge stops movement.
- 13.1 A kneeling gladiator who starts a phase kneeling may perform any move except RO. A second KN while already kneeling stands the gladiator.

### Special actions allowed by standard action

| Standard | Special actions allowed |
|---|---|
| F Forward | All |
| B Backward | No (K#) |
| SFL | All |
| SFR | All |
| SBL | No (K#) |
| SBR | No (K#) |
| C Charge | None |
| X Pause | No (Q) |
| S Stumble | Only one (L) or (R) |
| R Recover | Only (L) or (R) |
| KN Kneeling | No (Q) or (K#) |
| RO Roll | Only (Q) |

## 7. Movement Collisions

- 7.1 Players may move gladiators one at a time to avoid confusion.
- 7.2 Two gladiators cannot occupy the same hex. If their resolved written movement orders leave them in the same hex, a collision occurs. Collisions occur when both gladiators occupy the same hex after movement (exception: 7.3). A collision also occurs when two gladiators pass through each other and swap hexes. If one gladiator moves into a hex the other is leaving, and the moving gladiator stops in the vacated hex, there is no collision. When both gladiators move into the same hex without ending the phase there, it is treated as entering a vacated or just-passed-through hex, or as an evasive reaction, and no collision takes place.
- 7.3 If a gladiator moves into or through a hex in which another gladiator both started and ended the movement phase, a collision occurs and the moving gladiator must stop in the occupied hex to resolve the collision. Whether he wins or loses, any remaining written movement beyond the collision hex is cancelled.
- 7.4 Whenever a collision occurs it is resolved so that the loser vacates the contested hex as per 7.51. Exception: whenever a gladiator collides with a prone opponent who is not making a Roll move, the prone gladiator must surrender, ending the match (Advanced: Moment of Truth, 19.1).
- 7.5 Impact Factor: each gladiator computes IF = die roll + DRMs. Highest IF is the attacker (ties reroll the dice). The attacker may remain in the contested hex and push the other back, or vacate and leave the other in place.
- **7.5 Collision Impact Factor DRMs** (1981 rulebook and tables card):
  - +2 Heavy gladiator
  - +1 Medium gladiator
  - +2 Gladiator has large shield
  - −2 Gladiator has no shield
  - +2 Per hex the gladiator moved forward this phase
  - +1 Per hex the gladiator sidestepped forward this phase
  - +4 Gladiator is rolling
  - −3 Gladiator is ensnared
  - −1 Per hex the gladiator moved or sidestepped backwards this phase
  - −2 Gladiator is kneeling
  - −3 Gladiator attempted to recover weapon/shield
  - −2 Gladiator is stumbling
  - −1 Per stun factor of a previously stunned gladiator
  - +ST Add Strength modifier
  - +AG Add Agility modifier
  - Add modifier for positional advantage (8.2)
- 7.51 The highest Impact Factor is the attacker. Ties reroll. If the attacker remains, he faces the opponent, who vacates into the hex opposite the attacker's hex of entry. If the attacker did not move, the defender returns to the last hex occupied before the collision. If the attacker vacates, the defender remains in the contested hex. After placement, the gladiators face each other.
- 7.52 Subtract the defender's IF from the attacker's IF. Add that collision DRM to a two-dice roll on the Stun section of the Wound & Stun Severity Table (9.1). Stun extras on that table (weapon drop, shield drop, prone) apply. Stun that reduces available CF to 0 or less causes unconsciousness and prone (11.4, 9.36).
- 7.53 Assess stun and positional penalties due to the collision loser and check whether the defender stumbles (14.1). Being forced out of a hex by collision counts as moving directly backwards for 14.2 if the destination hex contains an object or prone body. **Errata 7.53: this check is made immediately after stun resolution, but the stumble results and attacker benefits do not take effect until the next phase.**
- **Errata 7.5:** if both gladiators moved and end their movement in the same hex, a collision occurs but neither gladiator receives positional-advantage modifiers. This does not apply if one gladiator does not leave his hex and does not change facing.

## 8. Combat

- 8.1 A gladiator may attack an opponent in any of the three hexes of his combat front. Only a Retiarius may attack an opponent up to three hexes away, using net or trident.
- 8.11 A gladiator cannot attack an adjacent opponent if both are facing so that neither is in the other's combat front.
- 8.12 If gladiator X has gladiator Y in X's combat front, but Y does not have X in Y's combat front, Y must rotate to face X, even if ensnared. Before that rotation, X calculates the 8.2 positional-advantage bonus from Y's original facing. The gladiator who rotated may still attack, but receives no positional attack bonus.
- 8.13 If each gladiator is within the other's combat front, neither rotates in any manner. Confirmed from 1981 rulebook PDF p.6 / printed p.5.
- 8.2 Positional Advantage Bonus: a gladiator who did not rotate under 8.12 may receive a CF bonus from advantageous position. The printed diagram assigns bonuses by the attacker's hex relative to the defender's facing. White adjacent hexes are sword range. Gray hexes are range 2 and pink hexes are range 3, used by Retiarius ranged weapons and thrown weapons or shields. Printed bonuses assume both gladiators are right-handed; if the defender is left-handed, swap +1 with +2 and +3 with +4. Canonical cells live in `src/data/positionalAdvantage.json`, keyed by cube offset from a defender facing 0 (north).
  - Adjacent sword-range hexes, defender facing north: front 0, front-left +1, front-right +2, rear-left +3, rear-right +4, rear +6.
  - The same left/right/front/rear pattern continues through range 2 and range 3: the forward centerline is 0, the rear centerline is 6, the left side is 1 then 3, and the right side is 2 then 4.
  - Verified cube offsets from a defender facing 0, written as `q,r,s=bonus`:
    - Range 1: `0,-1,1=0`; `-1,0,1=1`; `1,-1,0=2`; `-1,1,0=3`; `1,0,-1=4`; `0,1,-1=6`.
    - Range 2: `0,-2,2=0`; `-1,-1,2=1`; `1,-2,1=2`; `-2,0,2=1`; `2,-2,0=2`; `-2,1,1=3`; `2,-1,-1=4`; `-1,2,-1=3`; `1,1,-2=4`; `-2,2,0=3`; `2,0,-2=4`; `0,2,-2=6`.
    - Range 3: `0,-3,3=0`; `-1,-2,3=1`; `1,-3,2=2`; `-2,-1,3=1`; `2,-3,1=2`; `-3,0,3=1`; `3,-3,0=2`; `-3,1,2=3`; `3,-2,-1=4`; `-3,2,1=3`; `3,-1,-2=4`; `-3,3,0=3`; `3,0,-3=4`; `-2,3,-1=3`; `2,1,-3=4`; `-1,3,-2=3`; `1,2,-3=4`; `0,3,-3=6`.
  - Cumulative bonuses 8.21–8.24 are settled: +2 if the defender is stumbling, +4 if prone (including rolling), +4 if ensnared.
  - 9.33: positional-advantage CFs awarded at 0 CF must be used in attack and cannot defend.
- 8.21 +2 if the defender is in a Stumble standard move (14.5).
- 8.22 +4 if the defender is prone, including rolling (15.5).
- 8.23 +4 if the defender is ensnared in a net (17.35).
- 8.24 These positional bonuses are cumulative with the normal 8.2 bonus.
- 8.3 Combat Factor Allocation: total CFs available = current CF plus bonus CFs. Allocate to attack and defense, secretly, in the ten allocation boxes.
  - 8.31 Attack: any, none, or all CFs to attack. No more than half the available CFs, rounded down, may attack one body area; a single available CF may still attack. Fractions round down in favor of the defender. Multiple attacks are allowed; write approximate order with numbers.
  - 8.32 Defense: remaining CFs allocated to defense, distributed among the numbered boxes.
  - 8.33 Total allocated cannot exceed CFs available. Defense cannot exceed total CFs available for that phase.
- 8.4 Attack Sequence: attacks resolve in sub-phases. Up to five attacks per phase, sequenced by the Attack Sequence Chart. Canonical chart: `src/data/attackSequence.json`.
  - 1 attack: sub-phase 3
  - 2 attacks: sub-phases 2 and 4
  - 3 attacks: sub-phases 1, 3, and 5
  - 4 attacks: sub-phases 1, 2, 4, and 5
  - 5 attacks: sub-phases 1, 2, 3, 4, and 5
  - 8.43 Maximum five attacks per phase, regardless of CF total.
  - 8.44 Multiple attacks resolve in the order written.
  - 8.45 If opposing gladiators attack in the same sub-phase, the attack that presently has the most CFs is resolved first. If the attacks have equal CF allocations they occur simultaneously, and neither attack affects the strength of the simultaneous opposing attack. Confirmed from printed 8.45.
- 8.46 Damage applies immediately and may affect the opponent's next attack, even in the same sub-phase.
- 8.461 CF lost from an attack is deducted from the gladiator's next unresolved attack(s) of that phase. If that deduction reduces an attack's CFs to 0 or less, the attack is cancelled, but the Attack Sequence (8.42) stays the same. Confirmed from 1981 rulebook PDF p.7 / printed p.6.
- 8.462 If a gladiator who has just suffered a CF loss has no more unresolved attacks that phase, or the CF loss was not fully matched by a corresponding loss of CFs on yet-to-be-resolved attacks, the unmatched loss reduces the defense CF allocation of the next body area to be attacked during that phase. Even a 0 defense allocation becomes the corresponding negative number. Printed example: a 3 CF loss cancels a remaining 1 CF attack, and a later 1 CF attack against an undefended head has net attacker advantage 3. Confirmed from 1981 rulebook PDF p.7 / printed p.6.
- 8.463 If a gladiator suffers a CF loss, but neither he nor his opponent(s) make any more attacks in that phase, there is no additional penalty. The gladiator starts the next movement phase at his new reduced CF. Confirmed from 1981 rulebook PDF p.7 / printed p.6.
- 8.5 Attack Resolution:
  - 8.51 If the CF comparison is less than zero, use the zero column of the CRT and deduct one from the dice roll for each CF that the comparison is less than 0. When attacker CF equals defender CF, use column 0 with no dice adjustment.
  - 8.52 If the CF comparison is greater than five, use the "5" column and add one to the dice roll for each additional CF greater than five.
  - A modified three-dice roll of 19 is H+8, 20 is H+9, and each point above that adds one more. The printed CRT stops at 18. Confirmed from 1981 rulebook PDF p.7 / printed p.6.
- **Combat Results Table** (dice roll × net attacker advantage 0–5):

| dice | 0 | 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|---|
| 3 or less | M | – | – | – | – | S |
| 4 | – | – | – | – | S | S |
| 5 | – | – | – | S | S | S |
| 6 | – | – | S | S | S | S* |
| 7 | – | S | S | S | S* | P |
| 8 | S | S | S | S* | P | P |
| 9 | S | S | S* | P | P | P* |
| 10 | S | S* | P | P | P* | H |
| 11 | S* | P | P | P* | H | H |
| 12 | P | P | P* | H | H | H+1 |
| 13 | P | P* | H | H | H+1 | H+2 |
| 14 | P* | H | H | H+1 | H+2 | H+3 |
| 15 | H | H | H+1 | H+2 | H+3 | H+4 |
| 16 | H | H+1 | H+2 | H+3 | H+4 | H+5 |
| 17 | H+1 | H+2 | H+3 | H+4 | H+5 | H+6 |
| 18 | H+2 | H+3 | H+4 | H+5 | H+6 | H+7 |

- 8.6 Combat Results:
  - **M** Missed badly. Attacker is off balance and must cancel remaining attacks that phase. If attacked during the rest of the phase, the defender must deduct the CFs allocated to the attack from the defense allocation to the body area of the opponent's next attack.
  - **S** Shield Hit. Check for shield damage. If the defender lacks a shield, treat as a P result.
  - **S\*** Shield Edge Hit. Check for shield damage and add 1 to the shield-damage die roll. Check for shield dropped (12.1). If the defender lacks a shield, treat as a P result.
  - **P** Parried with Weapon. Check for weapon drop (12.2). If the defender lacks a weapon, treat as an H result.
  - **P\*** Parried with Weapon and Shield. Check for weapon drop (12.2). If the defender lacks either a weapon or a shield, treat as an H result. A Retiarius holding a trident parries without a shield (18.1), so P* against that defender stays a weapon-drop check rather than a hit.
  - **H** Body Hit. Check for wounds.
  - **H + #** Increased Severity Body Hit. Check for wounds with a +# DRM.

## 9. Wounds

- 9.1 A body hit (any H result) requires a wound check. Roll three dice, add the combat-result H number, and consult the Wound & Stun Severity Table. Record any wound in the appropriate body area.
- **9.1 Wound & Stun Severity Table**:

| three dice | wounds | stun factors |
|---|---|---|
| 8 or less | 0 | 1 |
| 9 or 10 | 1 | 2 |
| 11 or 12 | 2 | 3 |
| 13 or 14 | 3 | 4 |
| 15 | 4 | 5 |
| 16 | 5 | 6 |
| 17 | 6 | 7 & Weapon Drop |
| 18 | 7 | 8 & Shield Drop |
| 19 or more | Kill | 9 & Prone |

  Armor DRMs: A −8, B −6, C −3.
- 9.2 Armor protection:
  - 9.21 Complete armor (letter, no number): A subtracts 8, B subtracts 6, C subtracts 3 from the wound dice.
  - 9.22 Partial armor (letter + number): the number is the penetration threshold. The attacker rolls two dice. If the roll is equal to or less than (≤) the armor number, the armor protects and the letter's DRM applies. If the roll is greater than the armor number, there is no armor protection. Confirmed from printed 9.22.
- 9.3 Wound effects: wounds are checked off on the body-area record.
  - 9.31 The first box checked in a CF category reduces CF by the CF modifier shown for that category. Wound boxes are checked from the gladiator's W factor downward. Display 8 prints a K in box 1 of every area; box 1 is the kill box and is not a CF category. Each printed category applies −1 CF. The categories are the merged modifier cells on the 1981 log sheet:
  - Head: (2), (3–4), (5–7), (8–11), (12–15), (16–18). With W 12, boxes 12 and 11 sit in different categories, so the first two head wounds cost 2 CF.
  - Chest and Legs: (2), (3–4), (5–7), (8–10), (11–13), (14–16), (17–18). With W 12, boxes 11 and 12 sit in (11–13), so those two chest wounds cost 1 CF.
  - Groin: (2), (3–5), (6–10), (11–14), (15–18).
  - Arms: (2), (3–4), (5–7), (8–10), (11–13), (14–15), (16–17), (18). Arm CF loss is the weapon-drop modifier in 12.2.
  - 9.32 When all wound boxes in any one body area are checked, the gladiator is killed.
  - 9.33 A gladiator reduced to 0 CFs by wounds may remain alive and conscious. He cannot attack unless 8.2 positional-advantage bonuses temporarily return his CF to a positive number for that phase. Those positional CFs must be used in attack and cannot be used to defend. Unconsciousness and prone come from 9.36, when stun, or stun plus wounds, bring CF to 0 or less. Confirmed from 1981 rulebook PDF p.7 / printed p.6.
  - 9.34 If a living gladiator has current CF less than 0, the amount below 0 is added to all attack dice rolls made against that gladiator on the CRT in that phase, even if a positional advantage temporarily awards enough CFs to attack. Stun does not change the CF display (11.2), so this bonus uses the CF display, not CF minus stun.
- 9.35 Reducing Strength or Agility by a Critical Hit (9.5) does not further reduce CF.
- 9.36 A gladiator whose CF total is reduced to 0 or less by stun, or by stun plus wound losses, loses consciousness and is treated as prone in the current hex.
- 9.4 Critical Hits: whenever a body area suffers one or more wounds, there is a chance of critical anatomical injury. Compute 2d6 + max(0, wounds sustained in that attack − 1). Find that number in the dice-roll columns (2–6, 7, 8, …, 13, 14+) and read the cell in the row for the body area hit. This is a result lookup, not a pass/fail threshold. Confirmed from 1981 rulebook PDF p.8 / printed p.7 and Tables Back.
- **9.4 Critical Hit Table** (dice roll columns 2–6 through 14+), alignment confirmed from the 1981 rulebook and Tables Back:

| Area | 2–6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14+ |
|---|---|---|---|---|---|---|---|---|---|
| 1 Head | – | 1 | V | S | H | 2x | 2xM | 3xM | K |
| 2 Chest | – | – | 1 | 1 | ST | 2x | 2xM | 3xM | K |
| 3 Groin | – | – | 1 | 1 | AG | 2x | 2xM | 3xM | K |
| 4 Arms | – | – | – | 1 | ST | WD | SD | SAM | 2xM |
| 5 Legs | – | – | – | 1 | AG | LMP | STU | SAM | 2xM |
- 9.5 Critical Hit results:
  - – No additional effect
  - 1 Deep Cut: increase total wounds by one.
  - V Vision obstructed: reduce CFs by one for the rest of the match.
  - S Stunned: stun factors equal to two dice minus the defender's Constitution. A result of 0 or less is treated as 1 stun factor (11.2).
  - H Helmet lost: no further armor protection for area 1. If the gladiator has no helmet, treat as 3xM. Helmets cannot be recovered. Confirmed from 1981 rulebook PDF p.8 / printed p.7.
  - M Mortal wound: used with multiple wounds or a severed artery. The gladiator may continue the match but dies at the end and may not advance in the Campaign Game.
  - 2x Double the wounds sustained in this attack.
  - 3x Triple the wounds sustained in this attack.
  - 2xM Double the wounds sustained in this attack and inflict a mortal wound. The printed results list defines 2x, 3x, and M separately; the table cells combine them.
  - 3xM Triple the wounds sustained in this attack and inflict a mortal wound.
  - K Killed instantly.
  - ST Reduce Strength by one.
  - AG Reduce Agility by one.
  - LMP Lose movement capability in one phase of every turn starting with the next game turn.
  - STU At the start of any movement phase in which the gladiator attempts to leave the current hex, roll one die for each STU result. A 1 on any die replaces the written move with the Stumble standard move (9.51).
  - SA Severed Artery: one additional wound to the same body area at the end of each subsequent phase. The Critical Hit Table prints this result as SAM.
  - WD Weapon Dropped (12.2).
  - SD Shield Dropped (12.1).
  - 9.51 Critical Hit results are cumulative.

## 10. Shield Damage

- 10.1 Shields absorb hits only up to a point; then they are battered and useless.
- 10.1 All shields, regardless of size, start each match with 17 damage points. Both printed Shield Displays begin with a rightmost numbered box of 17.
- 10.2 When the defender suffers a shield hit (S or S*) on the CRT in a non-net attack, check shield damage: the attacker rolls three dice and adds current Strength and the CFs used in the attack (plus 1 for S*). Compare with N, the number in the rightmost unchecked Shield Display box.
- **10.2 Shield Damage**: 3 dice + ST + CF + 1 if S* compared with N. Tables card: result ≥ N damages the shield.
- 10.2 If the total equals N, check off that rightmost unchecked box.
- 10.21 If the total is greater than N, check off a number of unchecked boxes equal to one plus the excess.
- 10.22 If the total is less than N, there is no shield damage.
- Display 13, large shield, printed left to right: L, H, P*, P, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15, 16, 16, 16, 17, 17. Checking runs right to left, so the numbered boxes are 17, 17, 16, 16, 16, 15, 15, 14, 14, 13, 13, 12, 12, 11, 11, 10, 10, 9, then status boxes P, P*, H.
- Display 13, small shield, printed left to right: S, H, P*, P, P, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17. Checking runs right to left, so the numbered boxes are 17 down to 1, then status boxes P, P, P*, H.
- 10.3 When the last numbered shield box is checked, the shield is useless and must be thrown away. If that same hit also checks a P or H status box, resolve that CRT result. An H status result cancels a P status result from the same hit. A checked P* status box is resolved as CRT P*.

## 11. Stun

- 11.1 Stun factors come from a collision (7.52) or a Critical Hit (9.5). The mechanics differ by source.
- 11.2 Each stun factor temporarily reduces CF by one. Because the loss can be recovered, the CF Display is not changed. Stun factors are recorded in the Stun Display and subtracted from CF before Attack & Defense Allocation.
- 11.3 Stun from combat Critical Hits takes effect immediately and reduces CFs available for other attacks and defenses in the current phase, in the same manner as CF lost to wounds (8.46).
- 11.4 Stun that temporarily reduces CF to 0 or less renders the gladiator unconscious and prone (section 15) in the current hex. Collision stun uses the same available-CF test: current CF minus stun factors.
- 11.5 Recovery from Stun: after all movement in a phase, including collision resolution, stunned gladiators may attempt recovery. Roll a die and subtract one less than the die roll from CON. The remainder is the number of stun factors from before that movement phase that may be removed. Deduct this positive number from the current stun total.
  - 11.51 If the result is 0 or negative, no stun factors are removed or added.
  - 11.52 Removed stun cannot exceed the stun present at the start of the movement phase. Stun cannot be removed before it occurs. Record the new total in the next Stun Display box.

## 12. Shield & Weapon Loss

- 12.1 Shield Drop: any S* result in a non-net CRT attack may drop the defender's shield, regardless of damage. Roll three dice and subtract the attacker's current Strength and the net attacker's advantage. If the result is 0 or less, the shield is dropped. A shield may also drop automatically from a Critical Hit or collision. Confirmed from printed 12.1.
  - **12.1 Shield Drop (S\*)**: (3 dice − ST) − NAA ≤ 0. NAA = Net Attacker Advantage.
- 12.2 Weapon Drop: any P or P* result in a non-net CRT attack may cause weapon loss. The defender rolls three dice and subtracts the attacker's current Strength, net attacker advantage, and CFs the defender has lost to arm wounds. If the result is 0 or less, the weapon is dropped.
  - **12.2 Weapon Drop (P or P\*)**: [(3 dice − ST) − NAA] − Arm CF loss ≤ 0.
- 12.3 In both drop checks, attacking CFs are adjusted by the defending CFs on that body area. The adjustment may include positional-advantage CFs (8.2) and defender weakness (9.34). If the attack uses 2 CF against 3 defense CF, 1 is added to the drop roll instead of 2 being subtracted. Shield and weapon can both drop from the same attack if the result calls for both. Confirmed from printed 12.3.
- 12.4 Drop Location: a dropped item falls within five hexes of the defender. Direction: roll a die (1 = center front hexside, 2 = next hexside clockwise, and so on). Distance: die − 1. A modified result of 0 means the item falls in the defender's hex.
- 12.43 A dropped or discarded item is placed face up or otherwise marked.
- 12.5 Throwing Weapon/Shield: a voluntarily discarded weapon or shield may be thrown. The thrower picks the direction (12.41) and rolls a die for distance with no −1 modification (1981 12.5 / 12.42). This costs no CF and may occur at any time during combat resolution unless the thrower is ensnared, including after the 5th combat sub-phase. Combat resolution begins after both sides lock and reveal allocations, so 12.53 defense CF can apply.
  - 12.51 Discarded shield: Stun Severity Table with a −1 modification. A thrown shield has no effect unless it lands in a gladiator's hex and is thrown at that opponent's head. Head defense CF reduce the stun dice total (12.53).
  - 12.52 A discarded weapon that lands in a gladiator's hex is attacked on the 0 column of the CRT. An undamaged trident uses column 5; a damaged trident uses column 0. Normal positional advantage modifiers apply to the dice roll. Defense CF on the announced body area still apply (12.53).
  - 12.53 Defense CF allocations to a body area still apply to a thrown weapon or shield even if that area was already attacked in the same phase.
- 12.6 Shield & Weapon Recovery: a dropped or discarded shield, weapon, or net can be recovered by any gladiator adjacent to or in the same hex as the item, even if that hex is also occupied by an opposing gladiator. The item cannot be picked up if the gladiator already has a possession in each hand. A gladiator may never hold more than two items among net, weapons, and shields. When more than one item is reachable, the recovering player chooses which item to attempt (settled design decision 7).
  - 12.61 Recovery can be attempted once per phase at any time during movement if the gladiator is adjacent to or in the same hex as the item. The attempt is optional. An R move is a deliberate recovery attempt; other moves recover only when the player elects to try. Roll a die and add DRMs. A result of 0 or less succeeds.
  - **12.61 Recovery DRMs** (Tables card, verified): +3 opponent in hex with item; +2 opponent adjacent to item; +1 item is in an adjacent hex; +1 recovering gladiator is moving out of the hex he began the phase in; +1 Quick (Q) move this phase; +2 Charge this phase; +4 Stumble this phase; +4 collided before the recovery attempt this phase, cancels R move; +6 ensnared; +1 per current stun factor; +1 heavy; −1 light; −2 kneeling; −3 item is a net; −6 making an R standard move; −AG current Agility.
  - 12.62 If recovery is attempted from the last hex occupied that phase, opponent position is based on that last hex. If recovery is attempted before moving into another hex, opponent position is the one most advantageous to the opponent at any point during the movement phase.
  - 12.63 A recovered non-net weapon may be used in the same phase it is recovered, but attacks with it are halved, fractions rounded down in favor of the defender. There is no penalty to defensive use of a recovered weapon or shield to parry.
  - 12.64 A recovered weapon attacks at full effect on the phase after recovery.
- 12.7 Kicking: a gladiator may kick if a (K) special move and direction were written. He must be in the same hex as the item, and must not have sidestepped backwards or moved directly backwards into that hex. Only one kick attempt per movement phase.
  - 12.71 Kicking a dropped item uses a die and modifiers. **12.7 Kicking Weapon/Shield: Distance: Die − N (# of written actions).**
  - 12.71 A positive kick total succeeds and moves the object that many hexes in the indicated direction.
  - 12.72 If the result is 0 or less the kick missed and the object stays in the same hex. Confirmed from printed 12.71–12.72.

## 13. Kneeling

- 13.1 A gladiator must perform a KN or RO standard move in the first movement phase in which he can move after a prone result. No other standard move is allowed. Once prone, a KN move is required before standing. A gladiator who starts a phase kneeling may perform any move except RO, which must start from prone, if he wishes to use movement allowance that turn.
- 13.2 Any non-net attack against the legs of a kneeling gladiator is conducted at half strength, fractions rounded down in favor of the defender. A 1 CF attack halved to ½ CF may use CRT column 0.
- 13.3 A kneeling gladiator is predominantly defensive. Attacks made while kneeling are conducted at half strength, fractions rounded down in favor of the defender.

## 14. Stumble

- 14.1 Any gladiator who loses a collision (7.51) must check for stumble: roll a die and subtract all current stun factors. A result of 0 or less is a stumble. The stumble does not affect the current phase, but must be entered as the standard move for the next movement phase even if the gladiator would not normally move then. Movement allowance for the turn is not otherwise adjusted. The same sequence applies after certain net attacks.
- 14.2 A stumble can also occur when a gladiator moves backwards, directly or by sidestep, into a hex containing another object such as a discarded weapon, shield, or prone body. Roll two dice and subtract current stun factors, plus one for every hex sidestepped backwards this phase and two for every hex moved directly backwards. Being forced out of a hex by collision counts as moving directly backwards. A result of 1 or less is a stumble.
- 14.3 A gladiator under stumble orders checks at the start of the movement phase to see whether he falls prone: roll two dice and add Agility. A total of 7 or less means he falls prone in the current hex and immediately follows prone rules.
- 14.4 If a stumbling gladiator has not fallen, he still loses 2 CFs during combat that phase.
- 14.5 A stumbling gladiator who is attacked gives opponents a 2 CF positional bonus (8.2). This is replaced by the prone bonus if he falls prone.
- 14.6 Stumble moves do not count against maximum turn movement allowance unless combined with a special action.

## 15. Prone

- 15.1 There is no special notation for prone. The counter is laid flat in the current hex. Facing is the last front hexside if the last movement was backwards, and the last rear hexside if the last movement was forwards. After a collision, 15.1 is applied to the 7.51 placement facing toward the opponent. Collision pushback counts as backward movement. If the gladiator did not move, facing stays as placed by 7.51 (settled design decision 8).
- 15.2 The gladiator remains prone for the rest of the phase in which the prone result occurred.
- 15.3 A prone gladiator may not attack.
- 15.4 A prone gladiator defends at half strength: all CFs allocated to defense are halved, fractions rounded down.
- 15.5 A prone gladiator who is attacked gives the opponent a +4 CF positional bonus (8.2).
- 15.6 A prone gladiator who is unable to move (the current phase is one in which he is not allowed to write movement orders) and is in the combat front of an adjacent opponent who can make any attack with a positive net attacker advantage after defense modification must surrender. Falling prone during a phase in which he was allowed to write orders does not by itself force surrender; if he survives that phase, 15.7 requires KN or RO next. A conscious prone gladiator who can still plot KN or RO is allowed to write movement orders. In the Advanced Game, see 19, The Moment of Truth.
- 15.4 still halves prone defense. Errata 18.3 applies to trident attacks while the Retiarius holds the net, not to prone defense.
- 15.7 If a prone gladiator survives the phase in which he fell, the next standard move he is allowed to write must be KN or RO (13.1). In hotseat play, if that later phase was pre-plotted as something other than KN or RO, resolution pauses and that player rewrites the current phase as KN or RO before it is revealed.

## 16. Endurance

- 16.1 Gladiators lose CF from physical exertion. Losses become more likely as the match continues and remain in effect for the rest of the match.
- 16.2 Each gladiator checks for endurance CF loss at the start of each game turn beginning with the second turn.
- 16.3 Roll a die, add the current turn number, and subtract CON. Modify by −1 for light and +1 for heavy. A result of 6 or greater loses one CF. Update Display 9.
  - **16.3 Endurance Loss**: (die + Turn #) − CON ≥ 6. Light −1, heavy +1.
  - An endurance CF loss rechecks 9.36 consciousness when the gladiator has stun factors.
- 16.4 A gladiator may exceed movement allowance for a turn by one phase. When checking endurance, add one to the current turn number. Movement allowance for the next turn is reduced by two phases.

## 17. Use of the Net (Advanced)

The Advanced Game adds the Retiarius, armed with net and trident, and the Moment of Truth. All Retiarius opponents must be equipped with a small shield.

- 17.1 The Retiarius is a medium gladiator armed with net and trident. He rolls for armor (3.6) on the Medium table and for physical characteristics (3.7) normally. He does not start with a shield unless he later recovers one. Unlike other gladiators, a Retiarius may attack at the end of the movement phase by using the net. Net attacks must be written in that phase's movement orders. There are three net-attack types, and a Retiarius may never make more than one net attack per movement phase. Confirmed from printed 17.1.
- 17.2 Each net attack automatically expends a fixed CF cost. Remaining CFs are saved for trident attack or defense. The Retiarius cannot spend more or less than the required CF for that net attack.
- 17.3 Net Toss (TN): costs 6 CFs. May target any gladiator within the 15-hex combat front of the Retiarius. The attack hex does not have to be recorded.
- 17.31 A net toss may be used only once per three movement phases. If used in phase 7 of turn 1, it cannot be used again before phase 2 of turn 2. Unlike sword or trident attacks, a toss can be made only in a movement phase in which the Retiarius is free to move and write orders.
- 17.32 If no opposing gladiator is in the combat front after movement, the net is still considered thrown and missed, and cannot be used for the next two phases.
- 17.33 A net toss resolves on CRT column 0 with different results. Any H result ensnares (17.35). Any P or P* result causes a stumble check (14.1). All other results except M (17.6) have no effect.
- 17.34 Net toss attack modifiers (Tables Back; PN sign confirmed as −6):
  - +? Positional Advantage Modifier (8.2 diagram)
  - −2 Per CF loss to the Retiarius arms
  - +1 Per CF loss to the target's legs
  - +2 Target is adjacent
  - +1 Target is two hexes away
  - −6 Target is in written PN position
  - +4 Target is kneeling
  - +1 Per hex the target moved backwards this phase, including sidestep
  - +2 Target did not leave his hex
  - +1 Target is heavy
  - −1 Target is light
  - Retiarius net defense minus target net defense
- 17.35 An ensnared gladiator may not attack that phase. He must allocate CFs to defense and/or attempts to free himself.
- 17.351 Any attempt to escape a net must occur before the first combat sub-phase. The player records CFs spent to escape in Net Free (Display 11). Roll three dice and subtract the CFs allotted to the freeing attempt. If the result is 6 or less, the gladiator escapes, but must add any freeing-roll amount greater than 0 to all attacks made against him that phase, recorded as Net Loss (Display 12).
  - **17.351 Net Free / Net Loss**: 3 dice − NF ≤ 6 to escape; any freeing-roll amount greater than 0 is recorded as Net Loss.
- 17.352 If the escape fails, the Retiarius may immediately try to drag the gladiator prone before combat by rolling three dice and adding Strength plus any remaining CFs he wishes to spend. A result of 19 or more drags the still-ensnared gladiator prone.
  - **17.352 Dragged Prone**: 3 dice + ST + CF ≥ 19.
- 17.353 A prone gladiator ensnared in the combat front of an adjacent Retiarius is at the mercy of the Retiarius, provided the Retiarius holds a trident or sword and has remaining unused CFs with which to attack, and must appeal to the crowd (section 19).
- 17.354 Even a prone ensnared gladiator may try to escape as in 17.351 if he is not in the combat front of an adjacent armed opponent. A prone ensnared gladiator may not plot movement.
- 17.355 A standing or kneeling ensnared gladiator who failed to escape may still move but may not plot any special movement action.
- 17.36 A Retiarius who has ensnared an opponent may abandon the net to wield the trident fully (18.7). The opponent remains ensnared whether or not the Retiarius still holds the net.
- 17.4 Net Swing (SN): costs 4 CFs. May be used against any gladiator in the combat front within two hexes after movement. The exact hex does not have to be pre-recorded.
- 17.41 A net swing may be used only once per two movement phases.
- 17.42 If no opposing gladiator is in the combat front after movement, the net is still considered swung and missed, and cannot be used during the next movement phase.
- 17.43 A net swing trips the first target, friend or foe, in its eight-hex attack area from the Retiarius left to right. It is ineffective against a kneeling or prone gladiator.
- 17.44 A net swing resolves on CRT column 0 with different results. Any H result causes a stumble (14.3): the target must Stumble in the next movement phase, and the 14.3 fall check is made at the start of that stumble movement phase. Any P or P* result causes a stumble check (14.1). Neither result affects the current combat phase. All other results except M (17.6) have no effect.
- 17.45 Net swing attack modifiers:
  - +? Positional Advantage Modifier (8.2)
  - −2 Per CF loss to Retiarius arms
  - +2 Per CF loss to target legs
  - −2 Target is adjacent
  - −6 Target is in written PN position
  - +3 Per hex target moved backwards
  - +2 Per hex target sidestepped
  - +2 Per hexside target changed in the attack hex
  - +1 Per hex moved forwards
  - +1 Target is heavy
  - −1 Target is light
  - Retiarius net defense minus target net defense
- 17.5 Net Lay (LN#): costs 2 CFs, and may be used only against a prerecorded adjacent hex in the combat front. The net is laid prior to any movement that phase (6.4). The target hex must be written (1 = left front, 2 = center, 3 = right front).
- 17.51 A net lay may be used in every phase in which the Retiarius has normal movement, unless a recent swing or toss prohibits any net attack that phase.
- 17.52 If no opposing gladiator is in the specified hex after movement, the net is still considered laid and missed, and the CF is spent.
- 17.53 A net lay may be made only against a gladiator who moved into the target hex during that phase. The opponent need not end the move there.
- 17.54 A net lay resolves on CRT column 0 with different results. Any H result causes a stumble (14.3): the target must Stumble in the next movement phase, and the 14.3 fall check is made at the start of that stumble movement phase. Any P or P* result causes a stumble check (14.1). Neither result affects the current combat phase. All other results except M (17.6) have no effect.
- 17.55 Net lay attack modifiers:
  - +? Positional Advantage Modifier (8.2)
  - −2 Per CF loss to Retiarius arm
  - +2 Per CF loss to target legs
  - −6 Target is in written PN position
  - +5 Per hex moved directly backwards
  - +4 Per hex sidestepped backwards
  - +2 Per hex sidestepped forward
  - +1 Per hex moved directly forward
  - +1 Target is heavy
  - −1 Target is light
  - Retiarius net defense minus target net defense
- 17.6 The Retiarius automatically retrieves the net after each net attack unless the result is M. In that case the target grabs the net and both players roll a die and add Strength. The higher result controls the net; the Retiarius keeps control on ties. A gladiator who controls a grabbed net may drop it in any adjacent hex. A drop with no adjacent direction is illegal. A grabbed-net holder may not abandon that net under 18.7. Grabbed nets may not be kicked or thrown, including after that voluntary drop, but may cause a stumble like a discarded shield or weapon (12.4). The original owner who later recovers that dropped net holds it as his own net, not as a grabbed net.
  - **17.6 Grabbed Net (M)**: die + ST compared with die + ST.
- 17.7 Only one net attack is allowed per phase. A Retiarius with 6 remaining CFs may try a toss; with fewer than 6 CFs he may not.
- 17.8 No net attack is allowed in a movement phase in which the Retiarius was involved in a collision.
- 17.9 A non-Retiarius who grabs or recovers a net may use it if he does not also possess both a shield and another weapon, but suffers a −2 DRM on all net uses.

## 18. Use of the Trident

- 18.1 The trident attacks much like a sword and parries in the absence of a shield. CFs remaining after any net attack may be allocated for attack and defense as in the Basic Game (8.3).
- 18.2 The trident may attack any target in the combat front within two hexes.
- 18.3 While the Retiarius still holds the net, trident attacks are made at half CF, fractions rounded down in favor of the defender.
- **Errata 18.3:** Combat factors are not halved for defensive purposes. This applies only to that trident attack while the Retiarius still holds the net. It does not override Rule 15.4.
- 18.4 A Retiarius attacking at two-hex range cannot be attacked by that target in the same phase, except by a thrown object or against another Retiarius or other multi-hex weapon.
- 18.5 Any trident attack resulting in P* requires a break check: roll two dice and compare with the opponent's Strength. A result of 12 or more breaks the trident and causes a dropped-weapon result (12.4).
  - **18.5 Trident Parry (P\*)**: 2 dice + ST ≥ 12.
- 18.6 If the trident breaks, roll another die. A result of 4 or less allows recovery and use at one-hex range only. A result of 5 or 6 makes the weapon useless.
- 18.7 A Retiarius who loses the net (17.6) or abandons it at the end of combat may use the trident two-handed in any later combat phase in which it is his only weapon and he holds neither net nor shield. Voluntary abandon is allowed only at the end of combat, including a skipped combat phase, so two-handed full CF applies in a following combat phase. While a shield is held, trident attacks stay halved. Trident attacks are at full CF only when neither net nor shield is held.

## 19. The Moment of Truth

- 19.1 The Moment of Truth arrives when a gladiator starts a phase prone in the combat front of an adjacent armed opponent and is helpless because he is ensnared, unable to move (15.6), or unconscious (11.4). It is also caused by a collision between a standing gladiator and a prone, non-rolling opponent (7.4). The crowd then decides the downed gladiator's fate.
- 19.2 The downed gladiator's player totals all CFs allocated to attacks during the match and subtracts all CFs allocated to defense. That number is cross-indexed with a die roll on the Missus Chart.
- **Missus Chart** (die roll × Attack CFs − Defense CFs total):

| Die | 1 to 15 | 16 to 30 | 31 to 45 | 46 to 60 | 61 or more |
|---|---|---|---|---|---|
| 1 | Down | Down | Down | Down | Down |
| 2 | Down | Down | Down | Down | Up |
| 3 | Down | Down | Down | Up | Up |
| 4 | Down | Down | Up | Up | Up |
| 5 | Down | Up | Up | Up | Up |
| 6 | Up | Up | Up | Up | Up |

- 19.21 If net attack CFs minus defense CFs is 0 or less, the result is automatically Down. If the net total is greater than 61, use the "61 or more" column.
- 19.22 Down: the helpless gladiator is immediately killed by the victor.
- 19.23 Up: the downed gladiator is granted mercy (missus) and may leave the arena alive.
- 19.24 The appeal occupies an entire combined movement and combat phase, during which the victor may neither attack nor be attacked by any other gladiator in team combat. Other fighters who are not the victor or the downed gladiator still finish that phase. If another enemy remains active, the victor may dispatch the prone foe normally instead of allowing an appeal. Confirmed from 1981 rulebook PDF p.13 / printed p.12.

## 20. Team Combat

- These rules apply whenever a single gladiator is attacked simultaneously by two or more opponents.
- 20.1 After movement, if the single gladiator is in the combat front of more than one opponent, he pivots in the current hex to place all adjacent adversaries in his combat front as closely as possible, before positional modifiers are determined. If that is impossible, he must yield the least combined positional advantage.
- 20.2 Attack sequence is determined separately for each gladiator, except that a gladiator unattacked for the entire combat phase always attacks before the single gladiator in any shared sub-phase, regardless of allocated CFs. The single gladiator must announce which opponent each attack is aimed at.
- 20.3 Attack factors are not combined. Each attack on the same area is separate. The single gladiator's defense factors may be reused unless the attack comes from the three rear hexsides.
- 20.4 The single gladiator may not attack anyone outside the adjusted combat front.
- 20.5 Any gladiator not in the single gladiator's combat front may add his positional advantage modifier directly to any one attack. The single gladiator is the one attacked by more than one gladiator. The converted bonus applies only against that defender (settled design decision 10). This is the only case where a gladiator may put more than half of his CFs into one non-net attack. Example: 10 CFs normally allow 5 in one attack, or 6 with a +3 bonus; in two-vs-one the entire +3 may be added to one attack, yielding an 8 CF attack that uses the 5 column with a +3 DRM.
- 20.6 Two-on-one or team combats should be used only when each gladiator can be handled by a different player. Teammates should not communicate.
- 20.7 Historical team combats were often paired one-on-one around the arena for a set time, with optional later help among teammates. Groups may arrange team play as they prefer.

## 21. Experience (Campaign)

- 21.1 Experience points measure improvement from hard fighting and survival without crippling injury.
- 21.2 Subtract defense CFs used in the match from attack CFs allotted during the match and divide by 3, dropping fractions. That is the experience earned by each surviving gladiator. A survivor does not generate negative points for spending more CF on defense than offense. A gladiator who dies, including from a mortal wound at the end of the match, does not earn experience and may not advance.
- 21.21 Missus grants 5 extra experience points.
- 21.22 A kill grants 10 extra experience points.
- 21.23 If the opponent is granted Missus, the victor gains 15 extra experience points.
- 21.24 A slow kill (gradual elimination of one body area by two or more attacks) scores 20 points in turn 1, 15 in turn 2, 10 in turn 3, 5 in turn 4, and none thereafter. This bonus is added to the 21.22 kill award.
- 21.25 A fast kill (the first successful wounding attack to a body area causes the kill or Moment of Truth) scores 12 points in turn 1, 9 in turn 2, 6 in turn 3, 3 in turn 4, and none thereafter. This bonus is added to the 21.22 kill award, or to the 21.23 Missus award when the first wounding attack produces the Moment of Truth and the opponent is then granted Missus. A later severed-artery bleed is not that first wounding attack (settled design decision 9).
- 21.3 Experience may be accumulated indefinitely or spent immediately after a match. The printed table is:
  - Cost 25: +1 Training
  - Cost 35: +1 Agility
  - Cost 35: +1 Strength
  - Cost 50: +1 Constitution
  - Cost 50: +1 maximum wounds in each body area
  - A gladiator may buy from this list more than once after the same match, including repeating the same bonus, while enough unspent points remain. Purchased ratings apply to later matches. Combat Factor and Net Defense Factor are recomputed from the updated Training, Strength, and Agility ratings.
- 21.4 Injuries heal before the next match but may leave lasting harm. For each body area that sustained a wound, roll two dice and subtract the wounds healed in that area since the last match. A result of 1 or less causes a permanent loss. The amount failed is `2 − result`, because a result of 2 or more succeeds.
  - 21.41 Failed Head healing reduces Constitution by the amount failed.
  - 21.42 Failed Chest or Groin healing reduces Wound rating by the amount failed.
  - 21.43 Failed Arms healing reduces Strength by the amount failed.
  - 21.44 Failed Legs healing reduces Agility by the amount failed.
- 21.5 Matches are arranged as in the Basic Game. With two campaign players, the surviving characters fight each other. A newly created opponent is generated when a character is killed or when a solo campaign needs the next foe. If the gladiator is killed, Campaign play continues with a new randomly generated character, and that new character starts with zero victories.
- 21.6 The Campaign winner is the first player to score ten victories with the same character. A mortal wound in the last match still counts as a win, and the gladiator dies a free man.

## 22. Owning Gladiators (Campaign)

- 22.1 Campaigns may follow a stable of gladiators from a training school (ludus). Experience, purchases, and healing from section 21 still apply to those gladiators.
- 22.2 Each player begins with a stable of five gladiators and 10,000 sesterces. The gladiators are generated as in the Basic Game.
- 22.3 Each player rolls three dice to see whose gladiators fight. Tied high rolls are rerolled until two distinct owners remain. The two highest totals each select a gladiator. The highest roller chooses first and chooses armament (trident or sword). The other player then selects an opposing gladiator and takes the refused armament or the short sword. A Retiarius never faces another Retiarius. Choosing the trident uses Retiarius equipment for that match; choosing the sword uses the gladiator's generated Basic Game type.
- 22.4 After each match, a school offers a newly generated gladiator for sale to replace each one lost. The replacement is sold to the highest bidder. A player with enough money can keep at least five gladiators. If nobody bids, the replacement is unsold.
- 22.5 Each owner must bet at least 100 sesterces on his own gladiator. The minimum bet doubles each time the opponent offers better odds, up to 1,600 sesterces at 5-1: 2-1 forces 200, 3-1 forces 400, 4-1 forces 800. The owner offering odds stakes the base 100 sesterces. Side bets among other players are unrestricted.
- 22.6 An owner is eliminated if he cannot back mandatory wagers or no longer owns a surviving gladiator.
- 22.7 An owner whose gladiator becomes the Emperor's Champion and wins freedom is paid 10,000 sesterces.
- 22.8 The Financial Campaign winner is the owner with the most money after a predetermined number of matches, or the last owner who can still back wagers and keep at least five gladiators.

## Official errata (The General, Question Box)

1. **6.1** Delete the last sentence.
2. **6.3** Add to the Stumble definition: this check is made after movement notation but before movement execution, and supersedes any marked movement if a fall results.
3. **6.4** Add to the QUICK MOVE definition: "or used more than once."
4. **7.5** Add: If both gladiators moved and end their movement in the same hex, a collision occurs but neither receives positional-advantage modifiers. This does not apply if one gladiator does not leave his hex and does not change facing.
5. **7.53** Add: This check is made immediately after stun resolution, but stumble results and attacker benefits do not take effect until the next phase.
6. **18.3** Add: Combat factors are not halved for defensive purposes. This note applies only to the Retiarius trident attack while the net is still held. It does not cancel Rule 15.4.

## Colosseum Edition v5.1 — differences (reference only)

Do not treat these as 1981 rules unless later chosen.

- Renumbered: Basic 2–18, Advanced 19–30, Campaign 31–39.
- Adds fighting styles, optional weapons, unarmed combat, special attacks and defenses, two-handed fighting, cleaving, arenas and obstacles, beasts, solitaire, and mounted centurions.
- Campaign adds talents, luck, prestige, social origin, customized armor, arranging matches, lanistas, and random events.
- Confirms NF = TR + AG.

## Resolved verification items

The following formerly ambiguous items are settled from the 1981 rulebook, Tables Front/Back, and official errata:

- 5.1 facing: the counter front faces a single hexside, not a corner.
- 8.13: if each gladiator is in the other's combat front, neither rotates.
- 8.2 diagram: verified from the 1981 rulebook page 6 display. Adjacent bonuses are front 0, front-left +1, front-right +2, rear-left +3, rear-right +4, rear +6, with the same pattern on the range-2 and range-3 rings.
- 8.42 Attack Sequence Chart: 1 attack in sub-phase 3; 2 attacks in 2 and 4; 3 attacks in 1, 3, and 5; 4 attacks in 1, 2, 4, and 5; 5 attacks in 1–5.
- 8.45: equal CF attacks in the same sub-phase resolve simultaneously.
- 8.463: leftover CF loss with no further attacks that phase has no extra penalty.
- 8.51 / 8.52: column 0 when attacker CF ≤ defender CF; column 5 plus dice adds when the comparison exceeds 5; modified 19 = H+8, 20 = H+9.
- CRT "3 or less" / column 5 = S.
- 9.22: partial armor uses two dice; armor protects on a roll ≤ the armor number.
- 9.33: 0 CF from wounds leaves the gladiator conscious; 8.2 CFs are attack-only.
- 9.4: Critical Hit Table is a lookup of 2d6 + (wounds − 1), with the aligned rows recorded above.
- 9.5 H: no helmet treats H as 3xM.
- 10.2 / 10.21 / 10.22: shield damage uses ≥ N against the rightmost unchecked box, with the printed equal / greater / less cases.
- 12.72: kick total of 0 or less misses.
- 17.1: Retiarius rolls armor and characteristics normally and starts with no shield.
- 17.34 PN modifier = −6.
- 17.351: 3 dice − NF ≤ 6 escapes. NF is the CFs allotted to the freeing attempt, not the Net Defense rating.
- 6.4 Lay Net is placed prior to any movement that phase.
- 17.44 / 17.54: H on swing or lay schedules a stumble; the 14.3 fall check is at the start of the next stumble movement phase.
- 18.1: a shieldless Retiarius holding a trident treats P* as a parry, not an automatic hit.
- 18.5: 2 dice + opponent ST ≥ 12 breaks the trident.

## Display values read from the 1981 log sheet

- Shield Display numbers and status boxes are recorded in section 10 and `src/data/shieldDamage.json`.
- Display 8 wound-track CF categories are recorded in section 9.31 and `src/data/woundsAndStun.json`.
