# The four stages: one story, one rule each

Status: approved by the owner on 2026-12-26. The voices are built, and so are the small faults of story (step 2), stage 1 with its bones, stage 2 with its breath, stage 3 with its eye, and the balance (step 4). Stage 4 is still easier than its target. Stage 4 has its own document, [black-court.md](black-court.md).

Positions are cells along the stage. The window moves about 21 cells in a second. The numbers come from `bun run sweep` at `2e99863`: 216 flights by three bots. Two of them steer, a "casual" one and a "skilled" one.

## What is wrong now

**The story**

1. The pilot has no voice and no reason to go down. CONTROL gives orders, and nobody answers.
2. The bosses do not speak. A narrator describes each one ("It is older than the moon") at the moment when it could say so.
3. CONTROL has one line in stage 2 and one in stage 3. Those lines were never recorded. The voice that betrays the pilot in stage 4 is missing from half of the game.
4. CONTROL says "One is open" after the first boss, but the game treats the locks as a secret until the third. Nobody in the story notices the slip.
5. The text of stage 3 says that the eye is half asleep, and that it opens at the last kill. The picture shows it wide open from about cell 1,700.

**The design**

1. The place and the play do not touch. Stage 1 has painted ribs, stage 2 has a door that opens, and stage 3 has an eye that looks. None of them does anything to the pilot. Only stage 4 has a rule of its own.
2. Stages 1 to 3 are one stage three times: a base near 600, a fight at 1,200, a base near 1,600, heavy ships, then the boss.
3. The halfway fight is the same arena three times. Only the list of ships changes.
4. Two things stand in the wrong place. A black hole hangs inside a trench of ice. A gate that somebody built to keep the way shut stands among the bones, not at the door.
5. The game gets easier as it goes. The casual bot clears stage 1 in 6 of 12 flights, stage 2 in 7 of 12, stage 3 in 16 of 24, and stage 4 in 22 of 24.
6. In stages 1 to 3 no quiet stretch lasts 5 seconds on average, so there is no moment for a voice. Stage 4 has stretches of 6 to 10 seconds.

## The spine

Each stage asks one question, and the next stage answers it.

| Stage              | The pilot asks               | The rule of the stage                     | The lock says               |
| ------------------ | ---------------------------- | ----------------------------------------- | --------------------------- |
| 1. Approach        | Who died here?               | The dead are cover: bone stops every shot | We watch, so that you live. |
| 2. Orbital Trench  | What is it saying?           | It breathes: everything moves with it     | I sleep, so that it sleeps. |
| 3. Ganymede Core   | Who sends me?                | Do not be seen: what the eye finds, burns | I am the lock.              |
| 4. The Black Court | Who have I been speaking to? | The light is safe, and the voice lies     | You did everything I asked. |

Stages 3 and 4 are a pair. In stage 3 the light that finds the pilot burns. In stage 4 the light is kind, because CONTROL wants the pilot to arrive.

## Three voices

What carries a voice says who speaks. This holds with the eyes shut.

| Voice      | Carried by                              | On the screen    | What it is for                          |
| ---------- | --------------------------------------- | ---------------- | --------------------------------------- |
| CONTROL    | A bad radio: static, breaks, a squelch  | `CONTROL: ...`   | Orders. It always knows a little more   |
| The pilot  | A small recorder: a click at each end   | `Memo four. ...` | What the pilot sees, and starts to fear |
| The bosses | Nothing. An echo comes before each word | No name at all   | Warnings that sound like threats        |

Three turns use the rule against the player:

- In stage 3 the Elder has no voice, so it takes the pilot's. It leaves a memo that the pilot did not record.
- In stage 4 the pilot opens the radio and finds it dead. From then on CONTROL has no static. It speaks inside the head, like the bosses.
- The pilot is number four. The first three ships do not report. The last voice of the game is CONTROL, on the radio again, and it calls number five.

Each hull has a pilot of its own. All four say the same words, but for one memo in stage 2 that is each pilot's alone. The Elder takes the voice of the hull in play:

| Hull        | The pilot                                |
| ----------- | ---------------------------------------- |
| Scout       | Light, with a small shake                |
| Fighter     | A tired woman, a veteran                 |
| Heavy       | A worn cargo pilot, past fifty           |
| Interceptor | A young woman, cold and exact, who hunts |

Rules for a line: ten words or fewer when shots fly, and a memo only in a quiet stretch. Text is always on the screen while a voice speaks. A line is said once in a visit to a stage. Only a memo is said again: by the wreck, and by a press on the results or in the codex.

## The lines

"Now" marks a line that is in the game today. The other 39 are new, and two lines of now were never recorded, and all are recorded. The lines of the pilot, the Elder and number three have one clip for each hull. With the 17 lines for what a pilot did, the memo of a pilot who follows another, the four memos of one pilot alone and the three lines of the trial card, all below, the cruises, the eleven lines of chapter 0 and the 20 of the relay, there are 271 clips. Seven lines of stage 4 were recorded again without the radio. `src/ui/lines.ts` says at which cell or moment each line comes. `bun run plot` prints them all as one pilot hears them, and a test checks that the tables below quote the game.

### Chapter 0: First light

The first ship that reached the ice. It comes once, before the first run into stage 1, and it takes about one minute. There are no enemies and nobody can lose: the pilot learns to steer round the ice and to shoot it. Escape, Start or the Skip button ends it. `src/story/zero.ts` has all of it, outside `src/world`, so it breaks no saved run.

| When                   | Who        | Line                                                  |
| ---------------------- | ---------- | ----------------------------------------------------- |
| You arrive             | Home       | Valkyrie one, we hear you. What do you see?           |
| After it               | The pilot  | Ice. Clean ice. And a light under it.                 |
| Deeper                 | Home       | You are the first. Take your time.                    |
| The light grows        | The pilot  | It is warm. It should not be warm.                    |
| The radio dies         | Home       | Valkyrie one, say again. We are losing you.           |
| After 3 silent seconds | CONTROL    | I hear you. Go down.                                  |
| After it               | The pilot  | There you are. I thought I lost you.                  |
| A door of light        | CONTROL    | There is a door. Break it.                            |
| The door is broken     | See below  | Valkyrie one to home. There is light here. Send more. |
| Dark wings close       | The Seraph | Be not afraid, child.                                 |
| Black                  | CONTROL    | Number four. Go down.                                 |

- The screen calls home `CONTROL:` too, so nothing shows that another voice took its place. Only the sound tells: home has a good radio, and the new voice has no radio at all.
- CONTROL says "Valkyrie one to home" in the voice of the pilot. Nothing in the game may mark that line as false.
- The last line is the first with static. CONTROL has learned what a radio sounds like.
- The codex holds back VALKYRIE-01 until she comes as the first boss.

### Stage 1

| When                 | Voice   | Line                                                             |
| -------------------- | ------- | ---------------------------------------------------------------- |
| The start            | CONTROL | Go down. Break what you find. (now)                              |
| The empty aisle      | Pilot   | Memo one. This is number four. One, two and three do not report. |
| The first bones      | CONTROL | Do not stop for the bones. (now)                                 |
| After the first base | Pilot   | Memo two. The guns here are made of bone. Somebody's bone.       |
| Before the fight     | CONTROL | Some still move. Shoot them. (now)                               |
| The lost patrol      | CONTROL | They were lost before you came. (now)                            |
| After the ribcage    | Pilot   | Memo three. That patrol flew our formation. I have flown it.     |
| Before the boss      | CONTROL | That was one of ours. Break it. (now)                            |
| The boss comes       | Seraph  | Be not afraid, child. (as it takes its wings from its eye)       |
| Second form          | Seraph  | We were never yours. We were only watching.                      |
| Third form           | Seraph  | We burn to keep it in the dark. Turn back.                       |
| It dies              | Seraph  | Now nobody is watching.                                          |
| Clear                | CONTROL | Good. One is open. Go down. (now)                                |

### Stage 2

| When                  | Voice   | Line                                                        |
| --------------------- | ------- | ----------------------------------------------------------- |
| The start             | CONTROL | Do not listen to it. Go down. (now, not recorded)           |
| The first quiet       | Pilot   | Memo four. Control says one is open. I thought I killed it. |
| The first deep breath | Dreamer | Sleep. It is asleep. Sleep.                                 |
| After the first base  | Pilot   | Memo five. I hear singing. The radio is off.                |
| A moment later        | CONTROL | Nobody is singing. Go down.                                 |
| After the fight       | Pilot   | Memo six. I never told Control about the singing.           |
| The Door is past      | Pilot   | A memo of this pilot alone, below                           |
| Before the boss       | CONTROL | It only sleeps. Break it.                                   |
| The boss comes        | Dreamer | Hush, little one. You will wake it.                         |
| Second form           | Dreamer | We wrote it in the ice. Do not wake it.                     |
| Third form            | Dreamer | If I stop, it remembers.                                    |
| It dies               | Dreamer | Who will sing to it now?                                    |
| Clear                 | CONTROL | Good. Two are open. You are growing well.                   |

Behind the Door each pilot records one memo that the other three do not have:

| Hull        | Memo                                                                   |
| ----------- | ---------------------------------------------------------------------- |
| Scout       | Memo, not for the log. I am afraid. I fly faster then.                 |
| Fighter     | Memo, not for the log. I have done this before. I came back.           |
| Heavy       | Memo, not for the log. I keep one seat empty. Somebody is coming home. |
| Interceptor | Memo, not for the log. I count everything. Nobody is counting me.      |

### Stage 3

| When                     | Voice                       | Line                                                            |
| ------------------------ | --------------------------- | --------------------------------------------------------------- |
| The start                | CONTROL                     | One more. (now, not recorded)                                   |
| After the path is chosen | Pilot                       | Memo seven. I cannot tell where I end and the ship starts.      |
| After the first base     | Elder, in the pilot's voice | Memo eight. Do not break the last one.                          |
| A moment later           | Pilot                       | Memo nine. I did not record memo eight.                         |
| The last squadron        | CONTROL                     | They came to stop you. Do not ask why.                          |
| After the fight          | Pilot                       | Memo ten. No fleet ever launched a number three. So what is it? |
| Before the boss          | CONTROL                     | This is the last one. Break it.                                 |
| The boss comes           | Elder                       | Do you hear yourself?                                           |
| Second form              | Elder                       | Break me, and nothing holds it.                                 |
| Third form               | Elder                       | I am not the master here. I am the lock.                        |
| It dies                  | Elder                       | Who told you to do this?                                        |
| Clear                    | CONTROL                     | Good. It is open. Come in.                                      |

### Stage 4 and the ending

| When                     | Voice                 | Line                                                               |
| ------------------------ | --------------------- | ------------------------------------------------------------------ |
| The start                | CONTROL               | It is open. Walk. (now)                                            |
| The last gate            | Pilot                 | Memo eleven. I opened the radio. It has been dead since the bones. |
| Before the landing       | CONTROL, in the head  | You have grown enough.                                             |
| The landing and after it | CONTROL, in the head  | The seven lines of now, with no radio                              |
| The boss comes           | CONTROL, in the head  | You did everything I asked.                                        |
| Second mask              | CONTROL, in the head  | You preferred the voice with static.                               |
| Third mask               | CONTROL, in the head  | I was never on your radio.                                         |
| It dies                  | CONTROL, in the head  | Thank you. It is awake.                                            |
| The ending, 1            | Pilot                 | Last memo. The three were locks.                                   |
| The ending, 2            | Pilot                 | I broke them because a voice told me to.                           |
| The ending, 3            | Pilot                 | Somebody has to hold it shut. I am staying.                        |
| The ending, 4            | Pilot                 | Number five, if you hear this, do not come down.                   |
| The ending, 5            | CONTROL, on the radio | Number five. Go down. Break what you find.                         |

### The relay (story mode)

"Story" on the title flies chapter 0 and then the four stages, each with its own pilot. `src/story/relay.ts` holds the order, and a chapter stays open once it is reached. The stage mode keeps its own lines: a line with the need `story` is only for the relay, and one with `dream` is only for the stage mode.

- A pilot who breaks the lock stays there. The light of the ship goes out with the last words, and nobody flies down. "The way down" says that this pilot is grown over, shows who goes down next, and asks that pilot for a path where the next stage has one. Chapters 3 and 4 open with this page from the Story menu too, and after "Save and quit". CONTROL then gives the order of chapter 0 again: "Number four. Go down."
- The cruise of a chapter is 499 cells shorter than that of the stage mode. That is four breaths, so the water of stage 2 keeps its time. A line can have a cell of its own in the story (`inStory` in `src/ui/lines.ts`).
- In the cruise of the next chapter the old ship drifts by. Close to it the recorder plays, or at the latest 120 cells after the ship comes. The screen marks its words with "RECORDER:".
- A pilot who falls flies the same chapter again, without the cruise. After the ending, "Fly again" flies the whole chapter. The relay leaves no wreck for the stage mode.
- A chapter has no grade and no score to beat. The feats still count.
- A Fighter who lets the whole lost patrol live says "My wing is here. They kept my place." Other last words that depend on a choice wait for the choices.

| Chapter | Pilot       | The recorder                                                     | The new pilot                             | The last words                          |
| ------- | ----------- | ---------------------------------------------------------------- | ----------------------------------------- | --------------------------------------- |
| 1       | Fighter     | None                                                             | Your wing is down there. Go and get them. | My wing is here. I did not know them.   |
| 2       | Heavy       | Memo one. This is number four. One, two and three do not report. | Hyperion two is alive. Go down.           | I kept the seat. Nobody is coming home. |
| 3       | Interceptor | Memo four. This recorder says number four. So do my orders.      | Number three is down there. Find it.      | I found number three. It had my voice.  |
| 4       | Scout       | I am number four. So were the last two.                          | The way out is down. Walk.                | The ending                              |

Each pilot has a private memo in the own chapter: the Heavy and the Scout in the cruise, the Interceptor in the stage, and the Fighter in both. These lines have a `clip`: they play the clip of the same words in the stage mode. The Interceptor says memo seven after the recorder is found. There is no trial card, since it plays a recorder of number three.

The second mask of chapter 4 says "Valkyrie one to home. I have a thousand masks.", in two voices. Its clip is cut from two others.

The last words of the Interceptor stand until the hunt is built. Then "It got away. I am one short." comes back.

In chapter 4 the recorder plays twice. After the answer of the Scout the lock speaks from it, in the voice of the Interceptor: "I am not the master here. I am the lock." The ending of the relay is `endingOf(true)` in `src/ui/lines.ts`. Home answers once in it, in a warmer colour.

### Lines for a pilot with a mark

Built on 2026-12-27. A run remembers what its pilot did, and some lines then have other words. A mark is earned by flying. It changes words and never the fight. The results list the marks of the run under "it remembers".

| Mark     | How it is earned                                                                             | The results say                   |
| -------- | -------------------------------------------------------------------------------------------- | --------------------------------- |
| Bones    | The ship stands still for two seconds, right under a bone                                    | You waited behind the bones.      |
| Mercy    | All eight ships of the lost patrol are dark, and none was finished off                       | You left the lost patrol alive.   |
| Answered | The pilot does not fire for most of a second, as the Seraph speaks in a new form             | You held your fire when it spoke. |
| Carried  | The stick is free for a second in the first breaths of stage 2, and the water moves the ship | You let the water take you.       |
| Listened | The ship is near a Cantor for four seconds of one song                                       | You stayed near the song.         |
| Obeyed   | The ship stands on the side that CONTROL names, each time that a true order of stage 4 burns | You stood where CONTROL said.     |

Each of these lines takes the place of the one that comes at the same moment:

| Stage and moment        | Voice                | Mark            | Line                                                |
| ----------------------- | -------------------- | --------------- | --------------------------------------------------- |
| 1, before the fight     | CONTROL              | Bones           | You stopped. Some still move. Shoot them.           |
| 1, the walk to the boss | CONTROL              | Mercy           | You spared the others. Do not spare this one.       |
| 1, second form          | Seraph               | Mercy           | We were never yours. We saw you spare them.         |
| 2, after the first base | CONTROL              | Listened        | You stayed to listen. Nobody is singing. Go down.   |
| 2, the boss comes       | Dreamer              | Listened        | You listened. Hush now. You will wake it.           |
| 3, before the fight     | CONTROL              | Mercy           | They came to stop you. Do not spare these.          |
| 3, clear                | CONTROL              | Listened        | Good. It is open. Follow the singing. Come in.      |
| 4, after the orders     | CONTROL, in the head | Obeyed          | You obey well. That was the last order.             |
| 4, the walk to the boss | CONTROL, in the head | Bones           | I can see you now. You stopped for the bones.       |
| 4, the boss comes       | CONTROL, in the head | Obeyed          | You stood where I said. You did everything I asked. |
| 4, the boss comes       | CONTROL, in the head | Bones and Mercy | You disobeyed me twice. It opened all the same.     |
| 4, second mask          | CONTROL, in the head | Listened        | You listened to every voice I wore.                 |

Five more lines answer what the pilot did a moment ago. They take the place of no other line:

| Stage | Voice   | When                                                  | Line                        |
| ----- | ------- | ----------------------------------------------------- | --------------------------- |
| 1     | Seraph  | The pilot holds fire as it speaks, for the first time | You heard us.               |
| 1     | CONTROL | Right after it                                        | Do not answer it. Break it. |
| 1     | Seraph  | The pilot holds fire as it speaks, once more          | You held again. Go home.    |
| 2     | Dreamer | The water takes the pilot                             | There. Now it carries you.  |
| 2     | CONTROL | Right after it                                        | Steer. Go down.             |

- The Seraph fires no shot from the start of a change to 1.8 seconds after its first word. A pilot who holds fire in that time gets the mark, and must begin before the last 0.8 seconds of it. Escorts and older shots can still hurt.
- On a phone the thumb on the stick also fires, so a pilot there lifts the thumb for both marks.
- An answer comes at once: the voice stops after the first sentence of its own line and answers. The Seraph's comes 3.7 seconds after its first change, and 5.5 seconds after the second. An answer never breaks into the words of somebody else. If the fight ends first, it is not said, and the mark stays.
- The next line of the stage ends an answer, on the screen and in the ear.
- A mark lasts for the run: over the way down, and over a save. A new run and "Go down again" start with none.
- A line that is up when the mark comes keeps its words. The next one remembers.
- Where a pilot has the marks for two lines of one moment, the last of them in `src/ui/lines.ts` is said.
- A pilot with Obeyed, Bones and Mercy hears the plain "That was the last order.", because the boss then says "You disobeyed me twice."
- The rules are in `src/runtime/marks.ts`, outside the sim, so a change there does not break saved runs.

### The wreck

Built on 2026-12-27. The last stage run leaves something for the next one:

- After a run that ended, lost or won, memo one is "Memo one. The others went down before me. They do not report." It has no number, because the pilot is no longer number four.
- After a lost run, the wreck of that pilot drifts through the first stage of the next run. A pilot who flies within 60 cells of it hears one of its memos, in the voice of the pilot who fell. It waits while somebody speaks or the eye looks. It says it once, gives no bonus, and nothing can hit it.
- Without a pick it is the last memo of the lost run. "Another" on the results steps back through the memos of that run, says each one, and keeps the pick. A pilot who recorded nothing leaves a silent wreck.
- It comes on at cell 300, 380, 130 or 100 of stage 1 to 4. For most of the time that it is on the screen, there is room for a whole memo before the next line. `test/wreck.test.ts` flies each stage to check this, also with the window of a phone.
- The codex keeps each memo on the page of its pilot. Memo one stands there once: with its number if the player heard that, else without. Memo eight is the Elder's, so it is not there. The memos of the ending come only when the last of them was heard.
- The wreck is the plain hull of its class, grey and with no lamp and no engine. There is no wreck in the arena, in the daily run or after a win.
- The rules are in `src/runtime/wreck.ts`, outside the sim. Only the overlay draws it, so no saved or recorded run depends on it.

### The trial card

Built on 2026-12-28, as a trial. On 2026-12-29 it was decided that it stays: it costs the player nothing, and it names number three long before the voice does. After the first boss, a card stands above "Go down" on the way down: "The recorder of number three is in its chest."

| Answer   | Voice                              | Line                                         |
| -------- | ---------------------------------- | -------------------------------------------- |
| Play it  | Number three, in the pilot's voice | Memo. This is number three. I am still here. |
| After it | CONTROL                            | Number three never reported. Go down.        |
| Break it | CONTROL                            | Good. Go down.                               |

- It changes words only: no score, no gear, no mark and no later stage. "Go down" leaves it without an answer.
- It comes each time that the first boss falls, also in a run that was put away and flown on.
- The codex does not keep the recorder of number three, because no pilot of the player recorded it.
- The card is in `src/ui/trialCard.tsx`, and its lines are in `src/ui/lines.ts`.

Two pictures of stage 4 have no words, and both are only drawn. On the last steps one night-gaunt flies the other way, past the pilot and out (`src/render/fleeing.ts`). On "I am staying." the two horns of an elder gate shut round the ship, and the sign burns with the ship in it (`drawShutGate` in `src/render/overlay/structures.ts`).

The ending changes the canon in `CONTEXT.md`: the pilot becomes the fourth lock, and a new run is the next pilot. The three lines of now ("The three were locks. You broke them because a voice told you to. The voice is gone. Ganymede is not.") go away.

## The stages

Each stage keeps its enemies and its length. It gets a rule, one set piece that uses the scenery, three quiet stretches of 5 seconds, and one phase of its boss that uses the rule.

### Stage 1: The dead are cover

Bones lie on the play plane. They stop every shot, the pilot's too, and do no harm to a ship that touches them.

- **Teach (about 300):** one rib drifts down between the pilot and the first gunships.
- **Test (about 1,420):** the dead star comes here from stage 2, in place of the second gate. It swallows shots, so it is cover too, but it pulls.
- **Set piece, the Ribcage (1,600 to 1,850):** the window goes through the chest of a dead leviathan. The Ossuary, the base of now, sits where its heart was, and fires between the ribs.
- **The boss:** in its third form the Seraph fires curtains, and two ribs drift by to stand behind.
- **As built:** the side guns of the Ossuary stand 70 cells out, so the first three pairs of ribs leave a gap of 172 cells. With a smaller gap nobody could hit them, and the whole base flew past the pilot. The wave at 1,300 has two fighters in place of three, and two waves leave a heal. Bots clear as many flights as before (83 and 92 of 168, on seven seeds).
- **Balance:** the first fighters after the halfway fight, at 1,240, are three in place of four, and the last two columns of scouts (2,050 and 2,100) were one level weaker, until the Mi-Go took their place. The cluster of deaths at 1,740 was a fault of the bots: they hung in the pull of the dead star. They now fly round it. The cluster at 840 stays. It is the scouts of 740 (now 750), and with weaker or fewer scouts a pilot who only holds fire lives longer than `test/stage-opening.test.ts` allows. The skilled bot clears 300 of 420 flights (278 before), on 35 seeds.

### Stage 2: It breathes

About every 6 seconds the water draws in to the middle, then pushes out to the walls. It moves the pilot, the shots and the drops. The drifting ice turns one second before.

- **Teach (about 250):** two breaths with few enemies.
- **Test (about 900):** the Cantor sings, and the shots of its guards bend with the breath.
- **Set piece, the Door (1,700 to 1,950):** the window stops at the house of the Dreamer. The door opens on three breaths. Out: rings of light with one gap. In: the pilot has to hold away from the door.
- **The boss:** its whirl comes on the breath in, and its ring on the breath out.
- The elder gate comes here from stage 1 and stands where the city starts.
- **As built:** the first breath is at cell 240. The water moves a thing by a share of its distance from the middle, so the pull is strong at the walls and nothing in the middle. The slowest hull always flies faster. At the Door the water moves about the door, and on a phone the walls close in as they do for a boss. A light with a hard edge burns near the door on the breath in. On the breath out there are two rings, then three, then four, and their gap is a dark lane in the light. The boss breathes in its last form only: the other forms keep their own attack. To make room, the bastion at 300 and the Lancers at 1,760 are gone, the last base comes after the Door, and the last Lancers are one level weaker. The gate stands at 1,190, right after the halfway fight, or a tall phone would still show it at the Door. Bots that steer clear 232 of 336 flights on a desktop (226 before) and 276 on a phone (299 before), on 14 seeds. The casual bot clears 58% on a desktop.

### Stage 3: Do not be seen

The eye is half shut for the whole stage. When it looks, a pale column falls where the pilot is. It narrows for one second, then burns. The eye opens wide only when the Elder dies, as the text says.

- **Teach (about 250):** one slow look at an empty screen.
- **Test (about 900):** a look between the shots of the two Blooms.
- **Set piece, the Blink (1,700 to 1,900):** the window stops under the eye. It looks five times, and each look is faster. The last two come as a pair.
- **The boss:** the eye looks once in each of the last two phases.
- The pulsars stay. They are its small eyes, as the codex says.
- **As built:** the first look is at cell 172, not 250. The screen is empty there: the first memo is over, the first Wasps come after the light is out, and the first pulsar reaches the top edge only as it burns. The eye opens in the wall for the first time when it looks, and its pupil turns to the column. The light is 60 cells to each side as it falls and 22 as it burns, for half a second. It costs what a pulsar beam costs, and it burns nobody but the pilot. The second look is at 985, when both Blooms are on the screen. The third is at 1,275, on the belt of rock. The halfway fight has a look after 2 seconds, then one every 5 seconds. At the Blink the looks take 70, 60, 52, 46 and 46 gens to narrow. The last two are 60 gens apart: with 30, a pilot who left the fourth light toward a wall could not leave the fifth. The Blink needs an empty screen, so the last base comes after it (1,725, before it was at 1,470). The Cantor and the Reapers come before it (1,400 and 1,500, before at 1,700 and 1,620), and the shield is now the prize of the base. In the last two phases of the boss the eye looks after 30 and 170 gens. Bots that steer clear 480 of 672 flights on a desktop (512 before) and 611 on a phone (591 before), on 14 seeds. The casual bot clears 59% on a desktop (66% before), and both bots clear the stage with every hull and path. The fighter pays the most: it clears 75 of 168 on a desktop (99 before).

### Stage 4

The rule and the walk stay. The guards get harder, because this stage is the easiest for the bots now.

- **As built:** four Reapers of level 4 come in place of two of level 3: a pair from the left at 1,370, then a pair from the right at 1,410. With all four at once, a fighter or a heavy in the middle had no way out of their volleys, and two pairs in turn are as hard for the casual bot. It loses 607 lives to them in 840 flights, and the skilled bot loses 378. Two harder Bastions, a longer hold of the Bastions and a gun for the Wasps added nothing outside the noise on seven seeds, so those stay as they were.
- **Not reached:** the casual bot clears 76%, not 50%. On seven seeds, with harder Bastions, Reapers, Wasps and Lancers and two drops less, it still cleared 73%. The bots read the light, so the Orders and the boss take almost no lives from them. Only a change of the design can close that gap.

### The halfway fight

It stays in stages 1 to 3, and each one is fought by the rule of its stage: among bones, in the breath, under the eye. The bases of the fleets go away, since no fleet holds this place.

- **How it opens, as built:** while the window brakes, an elder sign burns on the floor and a ring of light runs out from it. The stations rise as the ring passes them, and it lights the four edges. They have the light of the portals and no line in them, so they say "you can fly through here". The light swells where the pilot can go out, and at the same time where the pilot would come in. It goes out as the window moves on, when the edges are shut again. Each ship of the ambush comes out of a seal that burns first, at the place where it will stand, and the first rocks grow. All of it is drawn only, in `src/render/overlay/halfway.ts`. It takes the places from the rule that plants the ships. The low graphics level draws no ring, and with less motion the light comes up in place.
- **The lost patrol, as built:** a beaten ship of the first fight does not burst, also not one that outlives the fight. Its light goes out, it stops firing, and it drifts. It pays what a kill pays, and the growth card comes when all eight are beaten, dark or finished off. Nothing aims at a dark ship, and only a shot of the pilot can finish it. It takes three times its whole hull, and for the first 40 gens nothing, so the salvo that beat a ship does not kill it. (One hull was too little: a shot that was meant for another ship goes through it.) Shots go through it, so it is never cover for a ship that still fights. After the fight nothing can hit it. The rules are in `src/world/adrift.ts`.
- **Balance:** on seven seeds the casual bot clears 55 of 84 flights (56 before) and the skilled bot 58 (59 before). Bots know nothing of the mark: the casual bot spares all eight in 62 of 80 fights, and the skilled bot in 44 of 77. With three hulls and the belt, on 21 seeds, the skilled bot loses a ship by accident in 56 of 223 fights (118 of 234 before), and the casual bot in 47 of 242 (59 of 238 before).

### The Mi-Go

Built on 2026-12-29. It is the mini-boss of stage 1, at cell 2,080, after the Ribcage and before the Seraph. It takes the place of the ring wave at 1,992 and of the columns at 2,050 and 2,100. Two columns of three scouts come before it. Stage 1 has no fight there that waits for it, so the window waits until it is gone.

- **What it does:** it hangs on a dead ship, on one side of it and then on the other, and tears pieces out of it. The pieces are its shots: a fan of three at the pilot. The dead ship is of the same class as the pilot's own, and its lamps are out.
- **The dead are cover, here too:** the wreck stops every shot, the pilot's and its own. Right below it nothing reaches the pilot, and he cannot hit it either. Each throw makes the wreck smaller, so the cover goes away.
- **The second form:** at half of its bar it opens its wings and flies from side to side with the last piece as a shield. The shield swings below it. Shoot past it. It throws five pieces at a time.
- **Easy to read:** this is the first mini-boss that a new player meets. Each piece rises out of the wreck for 0.8 seconds before it flies, and the head of the Mi-Go changes colour. There is one attack, and it is always aimed at the pilot.
- **Its small ones** come in on both sides with every third throw. There are two of them at most, and they go when it goes.
- **The words:** "Do not mind that one. It only collects." CONTROL says it once, as it comes.
- **What it pays:** the drone that the ring wave carried. If nobody beats it in 44 seconds it goes, and the next formation carries the drone.
- **Balance**, before and after:

  | Window  | Seeds    | Casual bot             | Skilled bot            |
  | ------- | -------- | ---------------------- | ---------------------- |
  | Desktop | 7 to 27  | 154 → 160 of 252 (63%) | 171 → 177 of 252 (70%) |
  | Desktop | 28 to 48 | 144 → 150 of 252 (60%) | 169 → 169 of 252 (67%) |
  | Phone   | 7 to 27  | 154 → 163 of 252 (65%) | 200 → 199 of 252 (79%) |

  Both bots clear the stage with every hull. The skilled bot beats the Mi-Go in 26 seconds on a desktop and in 35 on a phone, and the casual bot in 30 and 36. No bot lost a ship in this fight. The stage is about 25 seconds longer.

### Father Dagon

Built on 2026-12-28. He is a mini-boss: he comes up in the halfway fight of stage 2 when the hollow wing is beaten.

- **What he does:** first he holds a carved pillar and throws ice, three blocks at a time. A mark on the floor shows where each block comes down, 1.4 seconds before it does. The first mark is where the water will have the pilot by then, and the others are on both sides of it. Then he lets go. Once in each breath he takes the row that the pilot is in and swims along it, out at one edge and in at the other. The row lights up a second before he goes, and it is brightest at the edge where he comes in.
- **The edges are one for him also:** a body that large shows at both edges at once and takes hits at both. While he is on the screen in full he has only one body.
- **His words:** "You are not drowned yet. Turn back." He says them once, as he changes to his second form. He has no radio, so the screen does not say who speaks.
- **His people**, the Deep Ones, come out of his ice and come in with him over the edge. There are three of them at most, and they go when he goes.
- **What a mini-boss is:** two forms, a name and a bar as a boss has them, and no cry. Nothing hurts it while it comes up. If nobody beats it in a minute it goes down again, and the stage goes on. The growth card of the fight comes after it in both cases. Rocks, stations and pickups do not touch it. In a tall window it stands lower, or no shot would reach it.
- **Fair:** a mark and a row never lie in the top 15% of the window. He steers for nobody after the row is lit.
- **The ambush on a phone:** the ships at its sides stood partly past the edge. They now stand 16 cells inside it, in all three stages. Nothing moves on a wide screen.
- **Balance**, on a desktop: on seeds 7 to 27 the casual bot clears 151 of 252 flights (153 before) and the skilled bot 191 (188 before). On seeds 42 to 62 they clear 152 and 189 of 252. The skilled bot beats him in 29 seconds, and 215 times of 230. On a phone he makes the stage harder: on seeds 7 to 20 the casual bot clears 97 of 168 flights (118 before) and the skilled bot 140 (161 before).

### The Hound of Tindalos

Built on 2026-12-29. It is a mini-boss: it comes in the halfway fight of stage 3 when the last squadron is beaten.

- **What it does:** it comes only out of corners. Smoke rises in a corner for 1.5 seconds, and it runs along the line that the Hound will take. Then the Hound comes out, crosses in a straight line and folds into the angle that the line makes at the other edge. The line goes through the place where the pilot was when the smoke rose, so the pilot has to leave it. Shots hurt the Hound only while it is all out of its corner.
- **The pack:** at half of its bar it comes apart into three. They have one bar, and a wound of one is a wound of all. The three lines cross where the pilot was. The smoke of the first reaches the end of its line first, and the others follow 0.6 seconds apart. The pack is also its minions: it has no others.
- **The eye** looks at the pilot as the smoke rises: with each second wave of the first form, and with each wave of the pack. The light and the lines are at the same place, so one move can leave both. The looks of the squadron stop when the Hound comes.
- **The corners** are the four corners of the window. In a tall window the lower two are at 74% of its height, because the thumbs of the pilot are below that. The Hound never comes out of the corner that is nearest to the pilot. At the upper corners a panel can hide the angle, so the smoke reaches 110 cells into the field and the line is lit from end to end.
- **Fair:** a line never aims into the top 15% of the window. The Hound steers for nobody after the smoke rises. The edges of the fight are one, but the Hound touches nothing across them. As it changes it cannot hurt anybody.
- **The words of the pilot:** "It knows me. I have never been here." The pilot says them once, as the Hound changes. The first smoke of the pack rises after the longest of the four clips. The Hound has no words.
- **It leaves** after 50 seconds if nobody beats it, from inside a corner, and the growth card comes then also.
- **What moved:** the two wings of the last squadron are one level stronger, 2 and not 1. The fight is about 27 seconds longer now, and in that time the pilot mends at the stations. Without the stronger wings the casual bot cleared about 62%. A faster Hound changed nothing, because the bots leave each line.
- **Balance**, before and after:

  | Window  | Seeds    | Casual bot             | Skilled bot            |
  | ------- | -------- | ---------------------- | ---------------------- |
  | Desktop | 7 to 27  | 298 → 304 of 504 (60%) | 416 → 419 of 504 (83%) |
  | Desktop | 28 to 48 | 297 → 289 of 504 (57%) | 414 → 430 of 504 (85%) |
  | Phone   | 7 to 27  | 429 → 406 of 504 (81%) | 483 → 476 of 504 (94%) |

  The numbers were set on seeds 7 to 27 and then checked once on 28 to 48. Both bots clear the stage with every hull and path. The skilled bot beats the Hound in 31 to 33 seconds on a desktop and in 29 on a phone.

### The Piper of Azathoth

Built on 2026-12-29. It is the mini-boss of stage 4, at cell 1,570, in place of the Lotus. Stage 4 has no halfway fight, so it comes in the aisle, and the window waits until it is gone. From cell 1,860 on nothing changed.

- **What it does:** the floor round it is rings, each 30 cells wide. Each beat sounds one ring of every three, and it hurts only on the beat and only who stands in it. The ring that sounds next is dark and fills with ink. The light of the others is safe, as in all of the court. It fires no shots.
- **The broken flute:** at half of its bar the flute breaks. The beat was one in 0.96 seconds and always outward. Now it is uneven, 0.6 to 0.9 seconds, and it runs out and then in. The same ring never sounds twice in a row, so there is always a way out.
- **The dancers** are four at most. They go round it, and they move only on the beat. A new one comes on each second beat.
- **Seen and heard:** the ink, the swelling body and the dancers all show the beat, so a pilot with no sound can follow it. The flute plays one quiet note for each beat, and three wrong ones after it breaks. All of them follow the clock of the sim, and not the music. The fastest beats are 0.6 seconds apart, so nothing flashes three times in a second. With less motion the note lights its ring in place.
- **The words:** "That is the last song. Break it." The voice says it once, as it comes.
- **What it pays:** the weapon core that the Lotus carried. If nobody beats it in a minute it goes, and the next formation carries the core.
- **What it costs:** a pilot who stays in one place is hit on each third beat. A scout then loses a ship in about 16 seconds.
- **Balance**, before and after:

  | Window  | Seeds    | Casual bot             | Skilled bot             |
  | ------- | -------- | ---------------------- | ----------------------- |
  | Desktop | 7 to 27  | 393 → 384 of 504 (76%) | 413 → 403 of 504 (80%)  |
  | Desktop | 28 to 48 | 376 → 375 of 504 (74%) | 430 → 425 of 504 (84%)  |
  | Phone   | 7 to 27  | 444 → 436 of 504 (87%) | 504 → 503 of 504 (100%) |

  Both bots clear the stage with every hull and path. The skilled bot beats the Piper in 25 seconds on a desktop and in 24 on a phone, and the casual bot in 40 and 37. The stage is about 30 seconds longer. It is still far from the target of 50% for the casual bot, because the bots read the rings and step out of each one.

### The belts of rock

Built on 2026-12-28. A belt of rock lies across the aisle, once in each of the stages 1 to 3. The pilot shoots a way through, or flies to a way that is open. Stage 4 has none: it has its own rule.

| Stage | Cell  | Rock                  | Ways                  | What it adds                                                      |
| ----- | ----- | --------------------- | --------------------- | ----------------------------------------------------------------- |
| 1     | 457   | Stone with bone in it | 3, at 90, 240 and 390 | Nothing: it teaches. The elder gate stands in the middle way.     |
| 2     | 145   | Ice with light in it  | 2, at 150 and 330     | The breath shuts both ways, and opens them again above the pilot. |
| 3     | 1,200 | Stone with red veins  | 2, at 120 and 300     | The eye looks at 1,275, and a rock is cover from it, once.        |

- **A way is always there.** It is 56 cells wide, and a phone shows at least 40 of them, wherever the pilot is. The script names the ways, so they are the same in each run. `test/stage-belts.test.ts` flies every hull through every belt on 24 seeds and three windows, from each depth of the window, and nobody shoots and nobody is hit. Each hull can also hold its place and shoot its way through.
- **It cannot trap a pilot.** A rock breaks on the pilot who touches it, costs one hit, and does not push. All rows of a belt together cost that one hit. In the top 15% of the window a rock breaks and costs nothing, because a pilot up there could not see it come. The ships of the stage fly over the rocks.
- **The ice** turns with the ice of the water, one second before the breath. The cell of this belt may only move by whole breaths, 125 cells.
- **The shadow:** the eye is above the window. A rock takes its light for all that is below it, glows, and falls to dust as the light goes out. The column shows the shadow, so what is dark is safe. A pilot who holds fire keeps the cover, and one who shoots breaks it.
- **What moved:** in stage 1 the Lancers of 560 come at 600, when the belt is low, because its rocks stopped their shots and a pilot who only held fire lived too long. The scouts of 740 come at 750. In stage 2 the Wasps of 150 and 175 come at 100 and 125. In stage 3 the Cantor of 1,340 comes at 1,400 and the Cyclone of 1,400 at 1,425, so that no song begins over the belt.
- **Balance**, on seeds 7 to 27 on a desktop, before and after:

  | Stage | Target | Casual bot             | Skilled bot            |
  | ----- | ------ | ---------------------- | ---------------------- |
  | 1     | 65%    | 160 → 154 of 252 (61%) | 178 → 171 of 252 (68%) |
  | 2     | 60%    | 146 → 153 of 252 (61%) | 195 → 188 of 252 (75%) |
  | 3     | 55%    | 291 → 298 of 504 (59%) | 428 → 416 of 504 (83%) |

  On fresh seeds, 28 to 41, the casual bot clears 58%, 61% and 59% (60%, 61% and 58% before). Stage 4 has no belt, and its numbers are the same as before. On a phone, with three seeds, the casual bot clears 22 of 36, 26 of 36 and 66 of 72 (25, 26 and 61 before).
- A run that was saved or recorded before this change does not open any more: the sim is another one.

## How it is judged

- The casual bot clears about 65%, 60%, 55% and 50% of its flights, stage by stage. Both bots that steer clear each stage with every hull at least once.
- The casual bot on a desktop, before and after the balance, with bots that know the dead star:

  | Stage | Target | Before     | After       |
  | ----- | ------ | ---------- | ----------- |
  | 1     | 65%    | 45% of 420 | 59% of 420  |
  | 2     | 60%    | 59% of 420 | not changed |
  | 3     | 55%    | 58% of 840 | not changed |
  | 4     | 50%    | 89% of 840 | 76% of 840  |

  These are seeds 7 to 41. Seven of them move by about 5 points up or down in stage 1, and by 2 to 4 in the others. Stages 2 and 3 are inside that noise, so they stay as they are. Stages 1 to 3 are now equally hard for this bot, and stage 4 is still the easiest.
- A pilot who follows the rule of a set piece is never hit in it. A test flies the slowest hull through each one, as `test/stage-court.test.ts` does.
- Every line is understood by a transcriber through its own carrier, or a person has listened to it.
- `bun run look` shows each set piece on a desktop and on a phone, both ways.

## Order of work

1. The voices: the lines, the clips, and the quiet stretches that they need. This ships alone.
2. Small faults of story: the eye half shut, the star and the gate in their places.
3. The rule and the set piece of stage 1, then 2, then 3. Each one ships alone, after a sweep.
4. The balance of stage 4.

These four are done. After them came eight parts more, and all eight are built:

- [x] The arena closes for the halfway fight.
- [x] The opening before stage 1.
- [x] The passages from stage to stage.
- [x] The belts of rock.
- [x] Father Dagon, in stage 2.
- [x] The Hound of Tindalos, in stage 3.
- [x] The Piper of Azathoth, in stage 4.
- [x] The Mi-Go, in stage 1.

The voice model is for non-commercial use only.
