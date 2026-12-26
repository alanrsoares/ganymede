# Game-book story and character building: research

Status: research only, 2026-12-26. Nothing here is a decision. Numbers in brackets point to part 5. **[M]** marks a claim from my memory. **[S]** marks a claim that I saw only in a search result, not on the page itself.

The script now has 55 lines and 400 words. The longest line has 13 words. The pilot's voice says 19 lines, so each of those needs 4 clips. The other 36 need 1 clip each. A clip is about 27 KB.

## 1. What matters most

**1. The early story, heard again, is the main danger.** Sunless Sea put a written story into a game where captains die. Its designer calls that mix "the source of very nearly everything that's wrong with the game". It irritated players "who don't relish repeating early story" [1]. Kasavin's rule for Bastion was "No repeats" [2]. Here a run is 8 minutes, and each run says the same words. So new words on run two are worth more than a branch on run one.

**2. Teams keep the cost small with conditions, not branches.** Left 4 Dead had over 10,000 lines. Each line has a list of criteria. Of the lines that match, the one with the most criteria wins, and a general line is the default [3]. Emily Short names the gain: you are "never committed to having uniform coverage" [4]. Hades has more than 22,000 lines [5] and came from about 20 people [6]. Its patches raised priorities and repaired events "that were never playing" [7].

**3. Game-books remember with a few flags.**

- Dave Morris (Fabled Lands) separates a _flag_ (it happened, for ever) from a _state_ (it can change back). He wants few, with names that give nothing away [8]. Codewords are for results that can appear anywhere; a tick box serves one place [9].
- In Lone Wolf the reader picks 5 of 10 disciplines [10]. A finished book gives one more, and stats, weapons and special items go on to the next book [11].
- _Alone Against the Flames_ ticks each skill that the reader uses, and a survivor can improve it [12]. The character grows from what the player did.
- Many Fighting Fantasy books have one path to the solution [13]. Players of Deathtrap Dungeon complain of deaths with no warning [S].
- Choice of Games merges its branches at each chapter. An early choice changes a number, and the number decides a later scene [14]. Its target was 60,000 words written for 20,000 read [15].

**4. In an action game, a choice uses the verb of the game, and the game says that it was a choice.** Star Fox 64 opens routes by deeds: save Falco and fly under the arches, or hit more than 100 enemies [16]. Miyamoto wanted "if you rescue one thing, you'll lose something else" [17]. But one reviewer left the first stage without knowing that he had missed a route [18]. Jon Ingold shows a branch on an "invisible QTE" as one of the worst pieces of narrative design [19].

**5. A character is an opinion, not a number.** In Into the Breach some pilots get upset when you destroy mountains, and others enjoy it when an enemy drowns [20]. Numbers and quirks wear out: players of Rogue Legacy stopped picking traits when they "were no longer curious", and the second game pays gold for them [21]. Amnesia's sanity meter failed for most players. The team removed its challenge and kept the sound and picture, and many players feared it more [22].

**6. This story already has the loop that others had to invent.** Everspace uses clones to explain each new run [23]. In Returnal the player finds her own body, with a log that she "cannot remember recording" [24]. Number four, number five and memo eight are the same idea. The game tells it, but does not play it yet.

**Limits for this game**

- **When.** The run already stops four times: a growth offer after each halfway fight in stages 1 to 3, and the path. Any other choice should be flown.
- **Length.** In flight: ten words, as `docs/stages.md` says, in two rows of 40 characters [25]. On a stopped card: 80 Days uses 100 words or less at a time [26]. I suggest 40 on a phone.
- **Time.** A menu choice needs no clock, or one that the player can change [27]. A flown choice has a clock, so to do nothing must be a fair answer.
- **Sound off, pad, screen reader.** A remembered thing needs text, and a place to read it again. `src/ui/augmentOffer.tsx` already handles a pad, keys and a late thumb. **A gap now:** only the ending lines have `role="status"`. The lines in flight (`src/ui/scoreboard.tsx`) are small text with no such role, so a screen reader is not told [28].

## 2. Candidate mechanics

| Mechanic                              | Who did it                        | How it touches this game                                                                                      | Cost, and what it multiplies                         | Main risk                                                                      |
| ------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------ |
| **Codewords**, 3 to 5 in a run        | Fabled Lands [8]                  | One test each on the live world, as in `src/ui/feats.ts`. Saved beside the world in `src/runtime/savedRun.ts` | Small                                                | Nobody notices them                                                            |
| **The most special line wins**        | Left 4 Dead [3]                   | `lineFor` in `src/ui/lines.ts` gets conditions. The line of now is the default                                | Small. 1 clip for CONTROL or a boss, 4 for the pilot | Lines that never play. A test must find them                                   |
| **Obey or disobey the voice**         | Star Fox 64 [16], Spec Ops [29]   | The Orders in stage 4; the bones in stage 1                                                                   | Small if words change, medium if play does           | It does not look like a choice                                                 |
| **A line that one pilot has**         | Into the Breach [20]              | A condition on the hull in `lines.ts`                                                                         | Small. 1 clip, not 4                                 | Lost under fire                                                                |
| **The wreck of the last pilot**       | Returnal [24]                     | A record beside `src/ui/highscores.ts`. It plays an old memo in that hull's voice, so it needs no new clip    | Small as a picture, medium if it gives something     | "This is number four" is then wrong                                            |
| **A legacy** for the next pilot       | Lone Wolf [11]                    | A weapon core or a growth (`src/world/augments.ts`)                                                           | Medium. Multiplies balance work                      | Unfair scores. The daily run must ignore it                                    |
| **A log of memos**                    | Returnal [24]                     | A tab in `src/ui/codex.tsx`                                                                                   | Small, no clips                                      | A chore, if it shows "12 of 76"                                                |
| **Path as a key**                     | Lone Wolf [10]                    | `src/world/paths.ts`: a path opens lines or cards                                                             | Medium. Multiplies by 8                              | Most players see one eighth                                                    |
| **A page between stages**             | Game-books, FTL [M]               | A card like `augmentOffer.tsx`                                                                                | Medium to large. Texts × answers, × 4 if voiced      | It stops the run. Into the Breach tried text events: they "did not work" [30]  |
| **A route by flying to a side**       | Darius: 28 zones, 7 in a run [31] | `src/world/stages.ts`                                                                                         | Large. Multiplies stages, bosses, music              | Much of the work is unseen                                                     |
| **Dread that shows but never counts** | Amnesia [22]                      | The body (`src/hull/gear.ts`), the hum of the recorder                                                        | Medium                                               | It hides shots on a phone                                                      |
| **Stress that takes the stick**       | Darkest Dungeon [S]               | The sim                                                                                                       | Large                                                | I advise against it. That game had to make two other harsh rules optional [32] |

## 3. Three directions

**A. The ones before you.** Each lost run leaves a pilot behind: the hull, the path, the place, one codeword. _One moment:_ you lost the heavy in the Core. Now you fly the scout through the Approach. In a quiet stretch a dead hull drifts by, a furnace grown shut. You fly close. The recorder clicks, and the worn cargo pilot says: "Memo seven. I cannot tell where I end and the ship starts." You know that voice, because you were him. Four pilots become one crew over time, with clips that the script needs anyway. But it gives nothing on the first run, and your own pilot says the same words later.

**B. It keeps count.** The game watches a few acts of obedience, and the voices remember them. CONTROL and the locks do most of this, because their lines cost one clip and not four. _One moment:_ in stage 1 CONTROL says "Do not stop for the bones." You wait behind a rib, since it stops the shots. Three stages later the radio is dead, and the voice in your head says: "You stopped for the bones." (My example, not an approved line.) A player can miss that this was a choice, so the result screen (`src/ui/results.tsx`) must name what was kept.

**C. A page between stages.** The run stops, and the game is a book for 20 seconds. _One moment:_ the Seraph is dead. A card shows the recorder of number three in its chest. Play it, break it, or leave it. The heavy has a fourth answer: carry it home. The answer changes the next growth offer. This is the closest to a game-book. It also costs the most text, slows an arcade run, and grows old fast with few cards.

**Recommendation: B first, then the wreck from A, and C only as one trial card.** B builds the two small parts that A and C also need: codewords, and lines with conditions. It keeps the hands on the ship, it can stay outside `src/world`, and the story is already about obedience. The wreck then answers the main danger, repetition, for almost no sound work. A first size: 4 codewords, 12 variants for CONTROL and the locks, 4 lines that only one pilot has, and one wreck. That is 16 clips, about 0.4 MB.

One rule follows from the code. A flag that only changes words stays in `src/ui`. A flag from an old run that changes play must enter at launch, or `src/runtime/replay.ts` cannot fly the run again.

**Questions for the owner**

1. Does the count go up? Memo one says "This is number four" in every run, and each new number costs four clips.
2. May a choice change the ending, or only its words?
3. May a past run make the next one stronger?

## 4. Not found, not verified

- **Reading and choosing under fire.** I found no numbers for shooters or phones. The 40-word limit is my judgement. Test it.
- **Costs** in the table are my estimates.
- **Hades.** The order (filter, priority, then chance) comes from a developer's answer on Reddit that I could not open [S].
- **80 Days.** About 750,000 words, and 3% seen in one run [S].
- **Sunless Sea.** The rules (one legacy for each dead captain, with half of one stat) come from a wiki that I could not open [S].
- **Darkest Dungeon.** I did not open the talk by its designers.
- **Choice of Games.** The page is gone. I read an archive copy.
- **ZeroRanger** bets the player's progress before its last boss [33]. This fits "I am staying", but my only source is a thread by players.
- **FTL.** I found no developer source on its events.
- **Not studied:** Sorcery!, Way of the Tiger, Cultist Simulator, Signalis, OutRun, Ikaruga. Choose Your Own Adventure got a short look: its books had fewer endings over time [34].
- The repository changed while I read it. Count the lines again.

## 5. Sources

1. Kennedy, Sunless Sea postmortem: https://www.gamedeveloper.com/audio/postmortem-failbetter-games-i-sunless-sea-i-
2. Kasavin, Writing Bastion: http://kasavin.blogspot.com/2010/10/writing-bastion.html
3. Ruskin, Valve, GDC 2012 slides: https://cdn.cloudflare.steamstatic.com/apps/valve/2012/GDC2012_Ruskin_Elan_DynamicDialog.pdf
4. Short, Beyond Branching: https://emshort.blog/2016/04/12/beyond-branching-quality-based-and-salience-based-narrative-structures/
5. Hades talk, overview: https://www.gdcvault.com/play/1026975/Breathing-Life-into-Greek-Myth
6. Hades talk, slides: https://media.gdcvault.com/GDC+2021/33103_Korb.pdf
7. Hades patch notes: https://www.supergiantgames.com/blog/hades-updates/
8. Morris, flags and states: https://fabledlands.blogspot.com/2026/01/flags-and-states-in-open-world-gamebooks.html
9. Morris, actions and consequences: https://fabledlands.blogspot.com/2024/06/actions-and-consequences-in-open-world.html
10. Lone Wolf 1, disciplines: https://www.projectaon.org/en/xhtml/lw/01fftd/discplnz.htm
11. Lone Wolf 2, rules: https://www.projectaon.org/en/xhtml/lw/02fotw/gamerulz.htm
12. Alone Against the Flames: https://www.chaosium.com/content/FreePDFs/CoC/Adventures/CHA23145%20-%20Alone%20Against%20the%20Flames.pdf
13. Fighting Fantasy: https://en.wikipedia.org/wiki/Fighting_Fantasy
14. Choice of Games, By the Numbers (archive): https://web.archive.org/web/2023/https://www.choiceofgames.com/2011/07/by-the-numbers-how-to-write-a-long-interactive-novel-that-doesnt-suck/
15. Talk on CYOA structures, 2014: https://emshort.blog/how-to-play/if-discussion-club/transcript-of-may-10-2014-ifmud-discussion-on-cyoa-structures/
16. Star Fox 64 routes: https://www.videogameschronicle.com/guide/starfox-64-alternate-routes-stages/
17. Miyamoto, Nintendo Power 1997 (reprint): https://www.nintendoforums.com/articles/31/nintendo-power-interviews-miyamoto-about-star-fox-64
18. Star Fox 64 review: https://thekonnetwork.com/star-fox-64-review/
19. Ingold, GDC 2018 slides: https://media.gdcvault.com/gdc2018/presentations/Ingold_Jon_HeavesVaultCreating.pdf
20. Avellone on Into the Breach: https://steemit.com/gaming/@badastroza/interesting-people-27-chris-avellone-on-into-the-breach
21. Lee on Rogue Legacy 2: https://www.nintendo.com/us/whatsnew/indie-world-interview-rogue-legacy-2-game-designer-teddy-lee-talks-about-the-newly-available-heir/
22. Grip on Amnesia: https://www.gamedeveloper.com/design/game-design-deep-dive-i-amnesia-i-s-sanity-meter-
23. Rockfish on Everspace: https://www.ps4blog.net/2018/05/ps4blog-net-interview-rockfish-games-on-everspace/
24. Louden on Returnal: https://blog.playstation.com/2021/03/17/returnal-four-mysteries-from-the-new-story-trailer-answered/
25. Game Accessibility Guidelines, subtitles: https://gameaccessibilityguidelines.com/if-any-subtitles-captions-are-used-present-them-in-a-clear-easy-to-read-way/
26. Reading in games: https://www.gamedeveloper.com/design/how-to-remove-the-frustration-of-reading-in-games
27. WCAG 2.2.1, timing: https://www.w3.org/WAI/WCAG22/Understanding/timing-adjustable.html
28. WCAG 4.1.3, status messages: https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html
29. Williams on Spec Ops: https://kotaku.com/spec-ops-writer-on-violent-games-were-better-than-th-460992384
30. Davis, Into the Breach slides: https://media.gdcvault.com/gdc2019/presentations/Into%20the%20Breach%20Postmortem%20Final.pdf
31. Darius: https://www.hardcoregaming101.net/darius/
32. Darkest Dungeon switch: https://www.pcgamer.com/darkest-dungeon-gets-toggle-for-heart-attacks-and-corpses/
33. ZeroRanger, players' thread: https://steamcommunity.com/app/809020/discussions/0/685238975203451640/
34. Swinehart, CYOA: https://samizdat.co/cyoa/
