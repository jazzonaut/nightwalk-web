# Nightwalk // Blacklist

_Somewhere in this city, somebody knows you're coming._

## Playing Stage 1

Select **New game → Blacklist → Training → Shooting range**. The separate practice session uses the default city seed. Difficulty and puzzle selection apply only to Start game. You stay on a fixed roof and face the midpoint of a walking patrol in a red coat. Reset keeps the current optics.

The lower-right label identifies the equipped rifle or observation binoculars. The same equipment registry serves the city and Blacklist. Practice, duel and the fixed watch have one tool, so scrolling always adjusts zoom. The open crosshair and scope share the same centre dot.

| Default input | Action                                  |
| ------------- | --------------------------------------- |
| Right mouse   | Raise or lower the scope                |
| Wheel         | Change magnification, 4× to 48×         |
| Left mouse    | Fire one round                          |
| E             | Measure the surface under the crosshair |
| R             | Restart this shot                       |
| V             | Cycle through 117, 239 and 491 m        |
| Esc           | Pause                                   |

E, R and V follow the Interact, Street race and Toggle walking only bindings. The initial ROOF reading measures the patrol centre. LASER holds the last manual measurement until reset or another reading. At 491 m the round takes about 0.61 s, during which the walker covers about 0.77 m and the round drops about 1.85 m. Try the middle roof before the far one.

### Implementation boundaries

The practice target uses a single swept box and a commuter mesh. A hit ends the attempt and the subject disappears. A miss lets you fire again after cycling. The flash indicates contact with solid world geometry or the subject. Decorative geometry and passing traffic are outside the collision test. The scope reduces haze and scales angular mouse input by inverse magnification. The scope automatically zeroes to the surveyed roof. Aim at the height you want to hit and lead moving targets horizontally. The laser measures other surfaces without changing the zero. Unscoped shots still drop below the dot.

[Range configuration](../data/blacklist.json) uses XYZ positions in metres at foot level. Stations must see the full patrol within streamed chunks. The route extends by `patrol_half_width_m` on both sides of the subject along X. The stride is a full walking cycle. Positive round speed must exceed walking speed. Flight expires after `range_m / speed_mps` seconds. Zoom bounds and wheel multiplier exceed one. The zoom rate is an inverse-second damping rate. Scoped fog scale is in (0, 1]. Recoil is an angular displacement in radians with exponential recovery in seconds.

## Playing Stage 2

Middle-click to open the action wheel. Time stops while you choose. Click a wedge to act, or click the centre to resume. Right-click or middle-click again to dismiss it. Esc opens the full pause menu. **Guide shots** arms Thread and keeps it armed across shots until disarmed. **Slow time** toggles Overclock. Right click in flight to return to the roof.

Start in **New game → Blacklist → Training → Shooting range**. Try the second roof with the scope at about 20×. Press Q, watch the walker slow down, then press F and fire. Make small mouse corrections to bring the centre dot onto the red coat. The copper round at the bottom of the picture is a cinematic close-up. The dot shows the current direction of travel. Gravity and target movement still matter.

| Default input | In the range                                                                                    |
| ------------- | ----------------------------------------------------------------------------------------------- |
| Q             | Toggle Overclock. Slow the city to 6.5% speed while keeping full aim control.                   |
| F             | Arm or disarm Thread between shots. Firing while armed transfers the camera to the round.       |
| Mouse         | Steer in flight. Bend shows the current correction. At the limit, steer back or along the edge. |
| T             | Toggle guidance. Try a passive flight for comparison.                                           |
| Space         | Return to your roof early. The shot continues.                                                  |
| R / V         | Reset or change roofs, including during a shot. Optics and toggles persist.                     |

Settings → Gameplay → Blacklist saves both effects across sessions. Bullet rain effects control displacement and close-up refraction in rainy weather. Bullet time audio controls heartbeat, rushing air and background ducking. Rifle cues remain audible.

The controls follow the overhead, boarding, transit, jump and stride bindings. Q and F are independent. Thread has its own speed ramp and gives control back on impact or shortly after passing the surveyed distance. Overclock resumes if enabled. Switch both off to repeat the original experiment.

### Timing and visuals

The fixed tick stays at 60 Hz. Movement, weather, the patrol and projectile use scaled seconds. Aim, transitions and steering operate in real seconds. The camera travels through the streamed city, with a separate projection for the spinning jacket and wake. A pressure wave covers the cuts. The existing rain field reacts to the passing round, with an additional layer of refractive beads in screen space. Shooting from a roof and flying through the city use the same swept collision test.

In [blacklist.json](../data/blacklist.json), `overclock_scale` is a fraction in (0, 1). `time_response` is the damping rate per second. `thread_cruise_s` sets the nominal crossing time before braking. The last `thread_brake_fraction` of the route eases towards `thread_terminal_mps` in apparent metres per real second. The physical velocity remains in metres per simulated second. `thread_turn_rad` caps the magnitude of steering input offset in radians, below π/2. `thread_sensitivity` converts ordinary look radians to steering radians. The wide field of view must exceed the tracking field of view and stay below 120°. The wake radius also sets chase clearance. The [sound settings](../data/audio.json) use a beat period of 0.3–3 seconds and gains and ducking fractions in [0, 1].

## Playing Stage 3

Choose **New game → Blacklist → Training → Counter-sniper** to start on the 239 m roof. The Blacklist range stays available for practice. The duel uses three openings on each rooftop. Both rifles have travel time and drop. A single hit drops the rival. Your health depends on the damage you take. An incoming round remains dangerous after the rival falls.

| Default input | Duel action                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------- |
| A / D         | Sidestep between the openings. Hold a direction to reach the outside position.                                  |
| Hold S        | Duck behind the parapet, lower the scope and recharge Overclock. Release to return to the chosen magnification. |
| Q             | Slow time for up to 3.5 real seconds. A full recharge takes 6 simulated seconds in cover.                       |
| F             | Arm Thread. Your body stays where you fired while guiding the shot.                                             |
| H             | Toggle the rival's decision inspector.                                                                          |
| R / V         | Rematch with a fresh opponent sequence or cycle to another roof.                                                |

The keys follow the left, right, back and immersive bindings alongside the range controls. Try watching without firing. A glint reveals the rival's glass. A red glint means the aim is committed. Duck, move behind cover and come up at a different opening. Try the same peek several times, then stay low to see whether the other shooter takes the bait.

### Reading the rival

The Rival panel is on by default. It pairs the current action with a reason. The triangle marks where the opponent is looking on **your** roof. The mint diamond is your position. Duck and slide sideways while they hold the old angle to see the two separate. The triangle disappears when the rival stops watching. The panel never plots their route behind cover.

The amber bar fills as the rival settles their aim. At **LOCKED** they have committed to a point. Move or duck immediately. **INCOMING** means the round is already in the air. If you see **Timing peek**, vary your rhythm or stay low to draw a speculative shot. The H inspector remains available for detailed observations.

### What the rival knows

The rival knows the two rooftops. A sighting requires a clear line through the city and the same metal panels that stop rounds. A lens facing the rival speeds recognition. A visible flash can draw attention outside the ordinary sweep. A nearby impact can cause a retreat without revealing the firer's position. A report arrives later and identifies only the opening nearest the shot. The enemy can be looking in the wrong direction.

A brief probe can draw a response. Longer exposures let the rival track observed movement, lead a crossing and commit to a point. Repeated appearances at one opening shorten hesitation. Two similar gaps between sightings can prompt a speculative shot on the next disappearance. The rival can waste that shot. After firing, the rival ducks, shifts under cover and may briefly probe before settling again.

H shows the current decision, reason, evidence and estimate. On the schematic the amber dot is the rival and the mint dot is the last sighting. The dashed line is the watched or committed angle. The shaded field is the search sector before occlusion. Positions are lateral metres from each roof's centre. The inspector gives away the opponent's movement, so leave it off for a fair duel.

### Prototype limits and tuning

Movement is confined to the rooftop rails. The rival uses seeded rules and short-term memory within a duel. There is no citywide pursuit or learning across sessions. The rifle tests a swept target box. The rendered body and pose are approximations.

[duel.json](../data/duel.json) sets cover dimensions and lateral speed in metres and metres per second. Each gap must fit a body plus the variation in peek position. The sight sample interval must be shorter than a flash and the reaction time. Memory must outlast a hold. Lens angle is in radians, timing variation is a fraction, and probe and double-back probabilities are in (0, 1]. The rival's simulation clock slows with Overclock and Thread.

## Playing Stage 4A — Blue Hour

Choose **New game → Blacklist → Training → Begin watch**. The first assignment is surveillance from a fixed roof. The binoculars start at 9×. Scroll to zoom, right-click to switch between the scope and a 6× overview, and click a person to record a sighting. The field notes keep each confirmed identity. Watch for the difference between reading a message and taking a call. Click Mercer with the phone at his ear to complete the fourth entry. You can keep watching afterwards or middle-click and choose **Restart watch**.

Mercer wears burgundy. The white-jacketed escort listens and replies, lets him step away for a private call and takes up a new position. The uniformed guard works a separate circuit. Watch what happens when the escort touches her earpiece. The guard stops, listens, acknowledges and resumes the interrupted route. The first call is at the rail. Later calls can move to the other side of the terrace. The seeded routine varies the pauses on each pass and repeats from the same opening on restart.

Only a deliberate sighting counts. The optics check the nearest subject and solid city geometry. Decorative furniture and traffic do not participate. These are staged social routines. They do not yet react to the observer.

## Playing Stage 4B — Deployment

Choose **New game → Blacklist → Deploy**. You start on the street with an offer. Move around before accepting if you like. Press **E** (Interact) or choose **Accept contract** on the radial menu. Follow the mint marker and the site distance to the district. The target and security start their routines when you accept. Training → Begin watch remains available to study the routine. The watch stays at Blue Hour. Live contracts open at a surveyed venue with the target already partway through their routine.

Select a difficulty before deploying. The pause menu shows your current level. Restart keeps it. Higher levels give you less time to break contact before a report or a sniper lock. Your rifle keeps the same zero, travel time and drop.

| Level     | Guard and drone detection time | Sniper aim time | Cable reach and limit | Perfect score |
| --------- | ------------------------------ | --------------- | --------------------- | ------------- |
| Observer  | 100%                           | 100%            | 75 m, unlimited       | 1,200         |
| Explorer  | 85%                            | 90%             | 50 m, 10              | 1,440         |
| Wanderer  | 70%                            | 80%             | 42.5 m, 4             | 1,800         |
| Architect | 55%                            | 70%             | 35 m, 2               | 2,400         |

Cable placement is free. The training duel uses the same sniper timing. The shooting range patrol moves faster at higher levels. The fixed watch lets you learn Mercer's regular routine at any difficulty.

Check the site, target surname, optional bonus and escape plan before raising the rifle. Tap Space to jump or hold it to fire the jetpack. Release to recharge while rising or on the ground. Fuel appears beside HP until full. Free flight stays disabled. Choose your own route using the same two-anchor ziplines as Silence. Use **Find lift** on the radial menu for directions to a skywalk lift. At the entrance press **L** to call it. Inside, scroll to choose a floor and press **L** to travel.

### Stage 4B.2 — Field equipment

Scroll with optics down to cycle the five tools. Middle-click to select any other tool directly. Right-click to raise or lower optics. Scroll while aiming to zoom. Switching between raised optics keeps the same aim and clamps magnification to the new instrument's limits.

| Tool       | Use                                                                                                                                                                                                                      |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Rifle      | Fire with a click. A raised scope can glint when aimed towards a guard looking your way. Watch the exposure readout.                                                                                                     |
| Binoculars | Raise for a wide night view from 2× to 24×. Click a face or body to log it. A dashed line estimates travel at the current pace. Amber labels warn when guards face you. Logged names carry into the rifle while visible. |
| Spotlight  | Equip to light surfaces along your aim.                                                                                                                                                                                  |
| Zipline    | Click two surfaces to place a cable. Right-click to cancel an anchor or remove a highlighted cable.                                                                                                                      |
| Decoy      | Follow the dotted arc. Mint means the patrol is in earshot. Click once to throw. The first impact makes a noise. Switch tools while it flies.                                                                            |

Move close to attach automatically or aim at a nearby cable with Zipline equipped and press Interact. Use forward and back to ride and run to boost. Jump to detach or transfer to another cable under the reticle. Restart clears all placed equipment.

Middle-click opens actions including slow motion, bullet guidance and restart. The scope compensates for gravity to the centre of the terrace from your current position. Lead a moving subject yourself. Buildings, the deck, horizontal rails, canopy and back wall stop shots. Fine details such as rail uprights and tables are decorative.

### Stage 4C.1 and 4C.2 — Terrace security

**Deploy** runs the live response. **Training → Begin watch** keeps the original routine for reconnaissance. There are no extra controls.

Watch the guards before raising the rifle. A glint catches attention immediately. A guard who keeps seeing it for 0.45 seconds starts reporting it. A continuous 2.4 seconds confirms the threat. Lower the scope, change your angle or use binoculars. An identified guard under the binocular reticle shows their behaviour in the instrument panel. Intercepted radio appears briefly in the existing action line.

Guards can see a lit beam aimed their way, nearby movement and exposed cable rides. Each has to face the evidence with a clear sightline. One guard can see a crossing while the other misses it. Reports take 0.85 seconds. A search follows the last observation and the guards can lose contact. Try distracting the patrol with a decoy before crossing. The escort may pull Mercer back from the rail and step between him and the reported position. Check who is actually under your reticle.

A miss costs a rifle cycle. A distant gunshot gives a rough direction after the sound arrives. A visible flash, nearby solid impact or near miss can trigger evacuation. Mercer braces, then heads for one of the rear doors. You can still take a shot until he reaches it. On the first alarm he takes cover for six seconds. Reposition while he is inside. Once he returns, another confirmed alarm sends him fleeing. The door indicator fills as he runs. Reaching the doors this time ends the contract. Tag him before trouble starts to see his retreat path through the optics.

On Observer, escaping after hitting the target earns 600 points. Stay unseen from impact through escape for 250 more and spare all security for 150. A scope reflection, direct sighting, active sniper lock or confirmed drone contact can cost you the concealment bonus. Hitting a terrace guard triggers a retreat. Losing all HP ends the contract. Restart clears reports and restores the same starting positions. An optional goal awards another 200 points on Observer. Log the target with binoculars, finish without taking damage, or fire the decisive shot at least 14 metres horizontally from where you deployed, depending on the job.

### Player health and guard fire

Start each night and training duel with 100 HP. The bottom-left meter shows remaining health, recent damage and its source. Health carries between assignments. The no-damage bonus compares your health at acceptance and extraction. Damage uses the difficulty you chose, even as later contracts speed up enemy reactions.

| Difficulty | Sniper hit | Guard hit | Fall HP per excess m/s |
| ---------- | ---------: | --------: | ---------------------: |
| Observer   |         40 |        12 |                      2 |
| Explorer   |         60 |        16 |                    2.5 |
| Wanderer   |         80 |        20 |                      3 |
| Architect  |        100 |        25 |                      4 |

Ordinary jumps are safe. Landing faster than 20 m/s costs HP based on the excess speed, rounded up. A tall drop can kill you. Finish extraction on solid ground.

A guard who sees you during an alarm, after spotting your flash or during the manhunt can raise a weapon. Look for the guard's name and filling aim bar. Break sight before release or move across the line of fire. The escort gives Mercer priority, so the patrol can fire sooner. Guards hold fire if someone on the terrace blocks the shot.

### Stage 4C.3 — Overwatch

**Deploy** adds a counter-sniper above the club. The operator starts by checking Exchange, then changes openings behind two roof vents and sweeps the other perches. Watch for a short lens reflection. A quick peek can be a feint. Hitting Overwatch stops future shots and costs the target-only bonus. A round already in flight can still kill you.

Use binoculars to choose your moment. A raised rifle or visible muzzle flash can give you away in the sector under observation. If the amber aim bar appears, right-click to lower the rifle. A red bearing points towards the threat outside the scope. Once the shot locks, lower the rifle **and move**. The round takes time to arrive and the sniper has already chosen where to fire. Repeating a peek from the same place at regular intervals can draw a shot even after you lower the rifle.

An intercepted guard report can send Overwatch to check the wrong roof. Try throwing a decoy where the patrol can hear it. If the guards see you ride, the sniper can investigate the reported location. Two sightings can reveal the direction of travel. Breaking contact gives you a chance to reposition while the sniper holds your last angle.

**Training → Counter-sniper** retains the separate rooftop duel.

### Stage 4C.4 — Searchlight

Look towards the club at the start of **Deploy**. A twin-fan drone circles the club and sweeps one rooftop at a time. The shaft catches the rain and breaks across the edges of buildings. The lamp slows as it crosses the middle of a roof. With spatial audio enabled you can hear the rotors move past.

The feathered edge is safe. When the bright core reaches your eyes, **Searchlight** temporarily replaces the heading in the mission panel. Break contact before the bar fills by moving clear or getting behind solid cover. The drone corrects its aim in steps, so moving sideways can buy time.

After 1.3 seconds of continuous exposure the drone saves a sighting. Its radio call takes another 0.85 seconds. After the handoff the drone resumes its sweep. You can move before the guards and Overwatch check the reported position. The drone can also find a deployed cable anchor in its beam. Retrieving the cable removes that clue, but a report already in flight will still arrive. A guard who hears a decoy can pull the searchlight away from your route.

The drone observes and reports. It carries no weapon and a sighting alone does not end the attempt.

**One rifle hit** to the hull, either fan or the lamp brings it down for the rest of the contract. Lead the moving aircraft slightly. Shooting it cuts the searchlight and interrupts any unfinished transmission. Guards keep information they already received and can still notice your shot. Destroying the unmanned drone preserves the target-only bonus.

### Stage 4D.1 — Aftermath

A hit on the target returns you from Thread, lowers your rifle and starts the pursuit. The escort closes on the target and the patrol checks the deck. Overwatch can now spot you without a raised rifle. The drone sweeps from a reported position towards another plausible roof. Radio reports can describe a place you have already left.

### Stage 4D.2 — Disappear

Check the escape plan before firing. **Reach cover** requires 34 horizontal metres and solid cover blocking the view from the target site. **Clear cordon** requires 58 horizontal metres. A straight drop leaves you inside the search. Use cables, a jetpack or the street, then stay on foot while losing the pursuit. No extraction marker is required. Firing again moves the search origin. The escape meter fills after three uninterrupted seconds clear, or six if spotted. Once you meet the escape conditions the clock switches to seconds remaining. Losing cover on a shadow job, being seen or firing again resets the countdown. The light can interrupt escape before a full drone identification costs you the bonus. Follow the contact indicator and get behind cover. An incoming shot can still kill you.

If the target escapes, lose 200 points scaled by the current security level, down to a minimum bank of zero. The streak resets, and you can take another job immediately. Only death ends the night. Leaving for the main menu discards the active run.

### Stage 4D.3 — Read the edges

The top edge means straight ahead, the bottom means behind. Turn towards a signal to bring it to the top. Amber means a rifle is lining up. Red marks an incoming shot and flares on a hit. White means the bullet passed close. A soft gold pulse means someone has eyes on you. Pale blue warns that the searchlight is close, before the bright centre can identify you. Multiple signals can appear together.

### Stage 4E — Contracts

The first job and both follow-up offers draw from seven surveyed sites, including street terraces, tower roofs and Tide House on a river island. New runs avoid the last opening district when browser storage is available. The two offers favour districts visited least recently and provide different escape plans and bonus goals. Scout the jacket and confirm the name in binoculars. Each target has a different pace, preferred stop and time spent in conversation or on the phone. The same person can be more exposed at one site than another.

Expect one to three guards, up to two counter-snipers and an optional drone. Later contracts draw from stronger teams. A site with no sniper post can have extra guards. Security reaction and point values advance one difficulty tier per job up to Architect. Health damage, fuel and cable limits follow your original selection.

### Stage 4F and 4D.4 — Bank and redeploy

The report replays the decisive hit or your last shot if the target escaped. Scroll during the report to compare offers. Press **E** to accept the selected one immediately, or let the report fade. You can keep exploring with no active job. Press **R** to swap pending offers. Both actions are also on the radial menu. Acceptance preserves your position, facing, health, fuel, equipment and cables.

Each successful extraction raises the next job's score multiplier by 5 percentage points up to 1.5×. The multiplier is included in each award. The new game menu shows the best five runs on this browser for the chosen difficulty, with cleared contracts in parentheses. Each run can hold one place.

### Police pursuit

A confirmed hit brings the police into the escape. Stars show the scale of the response. **Searching** means dispatch is working from a lead. **Pursuit** means someone can see you. Watch the contact line for the observer and the edge indicators for direction.

| Stars | Response                                                                                                                             |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------ |
| One   | A marked patrol takes the call. The lead car follows a fast getaway. At a slower scene it stops in its lane and an officer gets out. |
| Two   | A second unit heads for your projected route. A helicopter sweeps the last reported area.                                            |
| Three | A third unit tries to close a cross street. Expect more officers and fewer open lanes.                                               |

A clean getaway can end before reinforcements arrive. Sustained sightings and more gunfire draw backup. The helicopter needs time to identify you. Move under cover before its meter fills. A hit on the aircraft makes it withdraw and brings the full street response. A downed officer also triggers lockdown and costs the clean bonus.

The harder the contract, the faster officers run and the sooner backup arrives. With continuous contact, lockdown takes about nine seconds on Observer and just over six on Architect. Officers need a clear look before aiming and stagger their shots. Use the warning to get behind solid cover.

If the helicopter beam catches you during the escape countdown, the timer pauses. Get out of the beam before the air meter reaches 100% to resume where you left off. Identification resets the timer. Moving back inside the escape radius or firing again still costs your progress.

At three stars the helicopter can drop one officer onto a roof. Break the spotlight lock before it reaches a clear hover to cancel the drop. The officer cannot fire during descent. Street crews cover the building below. Moving to a different roof leaves the landed officer behind.

If the trail leads to an open shop, home or office, one officer can enter and search the aisle while backup covers the exit. Door frames, partitions and shelves can break sight. A low counter can stop a round while leaving your head exposed.

Break sight, change direction, and use a decoy within earshot of a searching crew. Officers can lose you behind buildings and vehicles. Cars can carry you out of the area, but you need to get out and stay on foot to finish the escape. Firing again moves the origin of your escape radius.

### Stage 5A — The Impostor

After the first assignment, select **The Impostor** with the wheel during the report or **R** between jobs. Press **E** to accept. Three people wear the same jacket. Two have a conversation and two take phone calls. Your target is the only person who does both.

Raise the binoculars with right click. Click a suspect while they are speaking or listening to log **Talk**. Click while they are on a call to log **Call**. Checking the phone does not count. The routine repeats, so either clue can come first. The notes keep observations under the same letter across cycles. With both clues on one suspect, their name appears in the sights.

You can act on your own deduction. When **Log both clues** is offered, you need both observations for the bonus. Hitting either double, even during extraction, fails the assignment and costs the same points and streak as a target escaping. A correct hit starts the usual pursuit.

### Reading the instruments

Follow the mint half-moon towards the club. When the terrace leaves the screen, the crest moves to the edge and points back. Through the scope, only a small rim pointer appears when you lose the club. The bearing disappears during bullet flight.

The upper-right clock follows mission time. Overclock and Thread slow it down. During surveillance, the meter counts confirmed sightings and the call. On deployment it counts distinct roofs visited since acceptance. There is no reward for visiting every roof.

The small profile shows the elevation change from your eye to the club. A negative angle means you are looking downhill to the terrace. During a ride the profile follows the cable instead. The moving dot marks your position between the anchors.

In the scope, flight time is an estimate to the surveyed zero. Binoculars show the speed of the person under the reticle. A dash means no subject is in focus. The amber meter shows the rifle cycling. In Thread, **To zero** measures the remaining distance to the surveyed range and **Time scale** shows the percentage of normal speed. The final report shows the points earned or the reason for failure.

### Terrace configuration

In [blue-hour.json](../data/blue-hour.json), `recon_zoom_min` starts at 1 or above and must stay below rifle minimum zoom. `recon_zoom_max` covers the initial power up to the rifle maximum. `forecast_s` is a positive prediction horizon in seconds. The projection ends at the current destination. The guard facing cone extends `guard_half_angle_rad` radians either side of forward, strictly between zero and π/2. Scope reflection also requires the existing duel lens angle and an unobstructed view.

The surveyed firing roof and security sweep positions use world XYZ metres. The player chooses both anchors in play. Cable reach, sag, attachment and climb speed use the shared zipline settings in data/tools.json.

[blue-hour.json](../data/blue-hour.json) sets the observation point and deck origin in world XYZ metres for the default seed. The reserved roof ID suppresses rooftop machinery and its exhaust only during this session. Meeting, rail, window and perimeter points use XZ metres relative to the deck, positive Z towards the observer. The escort gap is lateral. The patrol needs at least two points. Height and walking speed lists are ordered Mercer, escort, patrol. The horizontal sight tolerance is in metres. The stride is one full two-step cycle in metres. Gesture response is a positive damping rate per second and yaw speed is radians per second.

All waits use simulated seconds. Pause variation is the fractional half-width of the seeded duration range in (0, 1). The radio reply delay must be shorter than the phone check, which must be shorter than the shortest possible call. Magnifications stay within the range optics limits, with overview at or below initial zoom.

The three original characters were generated with Scenario using Meshy 7.1 and rigged with the Meshy Mixamo template. Local GLBs include a textured mesh and a walk clip. The game layers hand, head and torso poses onto those rigs. Assets load on opening the briefing and the game needs no Scenario credentials.

## The promise

A first-person stealth roguelite played over one continuous night. A contract might take ten minutes of watching, one second of extraordinary action and five minutes of disappearing. The player can always put the rifle away and sit somewhere overlooking the city. Preserve free exploration and the existing game modes.

Start with the freedom of approach in Wildlands and MGSV, Hitman's observable routines, Dishonored's verticality, Sniper Elite's anticipation, SUPERHOT's control over time and Hunt's tension around sound. Nightwalk supplies the pace, solitude, weather and music. Borrow the separation of awareness, remembered leads and decisions from VectorZero. Its navigation assumes discrete storeys, so work out traversal in Nightwalk's continuous city separately.

## A night in Meridian

You're sitting in Blue Hour watching rain run off the canopy. The terminal vibrates. Contract 03 offers 4,800 points for Elias Mercer, last seen entering the eastern tower, 842 m away. Two counter-surveillance teams are confirmed.

You catch the night bus. A few streets early you get off and take a lift. Through the scope you see a drone circling the complex and guards crossing the bridge. A distant reflection suggests a sniper. Every few minutes the same executive steps outside for a smoke.

The shot is obstructed. You string a cable between two buildings and climb another 30 m. A storm approaches. Cut power to the neighbouring block. Night vision on. Lightning. Rain hangs in the air as you squeeze the trigger under cover of thunder. For a moment you ride the bullet and correct its path.

> Principal down. Possible shot from the west.  
> Negative. West tower was cleared.  
> Get eyes on the elevated railway.

You dismantle the cable and leave by lift. Half a minute later you're beneath an awning, watching a drone search the empty roof. **Escape is half the contract.**

## One night, one score

Choose a seeded city and a small loadout from the same starting equipment every run. Accept a job, travel, observe, plan an approach and exit, act, break contact, then disappear to bank points or risk unbanked points for a higher multiplier. Travel between jobs in the same city. Keep the pauses between contracts unhurried. Detection changes the problem. It doesn't end the run.

An illustrative escalation follows. Each step introduces a new decision.

| Job                  | Complication                             |
| -------------------- | ---------------------------------------- |
| Rooftop executive    | Basic security and a predictable routine |
| Courier              | Moving interception                      |
| Surveillance officer | Counter-sniper coverage                  |
| Impostor             | Identify the real subject among doubles  |
| Communications array | Coordinated patrols                      |
| Protected official   | Drone network                            |
| Convoy               | Pursuit after the interception           |
| Commander            | Active counter-intelligence              |
| Rival                | A contract on you                        |
| Finale               | Citywide manhunt                         |

Score completed jobs, discretion, difficulty, technical shots, few casualties, optional complications and escapes. Avoid farming kills or rewarding haste over observation. Test losing unbanked points on death. Compare local bests before considering daily and weekly shared seeds. No permanent power gains, shops, loot, crafting, skill trees or collectables. A rifle, sidearm and electronic tool may be enough.

## Security has to earn its knowledge

Each observer remembers an event's cause, place, time, reliability and source. Separate the confidence that something is wrong from the action chosen. A witness sees a fall. A listener estimates a bearing. A sniper sees a flash. A camera catches a departure. A drone finds a cable. Without witnesses a missed check-in may be the first clue. Only messages that get through should affect colleagues.

Search from the last observation and observed velocity. Split up, check plausible firing positions and intercept likely exits. Allow searches to fail and doubts to persist. A phantom shot, decoy cable or conspicuously disabled camera can support a false theory.

| Role         | Responsibility                                            |
| ------------ | --------------------------------------------------------- |
| Sentinel     | Protect access, investigate and check on colleagues       |
| Overwatch    | Study perches and watch exposed crossings                 |
| Search drone | Search between buildings with a drone spotlight           |
| Handler      | Assign search sectors and order evacuation                |
| Hunter       | Predict an exit and get there first                       |
| Spectre      | Rival augmented assassin operating under comparable rules |

Communicate intent through intercepted radio, turning heads, glints, torches, rerouted patrols and evacuations. Keep a developer view of actual observations, shared leads, decisions and predicted positions. Never feed hidden player coordinates into an investigation.

Security adapts across jobs only to discovered tactics. Repeated distant shots lead to covered crossings, blackouts to generators, cable use to watched anchors, skycraft escapes to aerial patrols and isolated disappearances to paired guards. An unseen method stays useful.

Late in the night a message arrives. Someone has accepted a contract on you. The rival studies your past attacks and waits until you're distracted. The first warning might be a zipline you didn't place.

## The city as equipment

Disable unrestricted flight in this mode. Combine powered cables and transfers, lifts, stairways, skywalks, controlled descents, buses and passing skycraft. Persistent cables can be traced, watched or cut. Plan a second way down.

Prototype a single electrical circuit. Extinguish signs, windows, lamps and reflected light together. Keep headlights, emergency generators, torches and drone beams. A blackout can strand your escape lift. Share illumination rules between perception and rendering. Rain masks steps, thunder covers a report, lightning exposes silhouettes and fog shortens sightlines. Test wind only after basic shooting feels good.

## Abilities to prototype individually

- **Overclock** slows the world while preserving aim. Suspend raindrops, stretch reflections, muffle the music and bring the heartbeat forward. Try a last instant to react to incoming fire.
- **Thread** transfers perception into a projectile. Limit how far the player can bend the shot while allowing repeated corrections. Preserve the value of a clear firing angle and leave the player vulnerable while away from their body.
- **Echo** reveals a fading architectural snapshot through buildings. Old signatures stay where they were observed. Skilled enemies may detect the pulse.
- **Nightfall** cuts a circuit and creates a disturbance without revealing the operator.
- **Phantom** manufactures evidence through a flash, noise, silhouette or thermal trace.

Test shared energy so committing to the shot limits escape options. Optical sights preserve detail, night vision struggles with glare, thermal struggles with heat and glass, and structural vision shows incomplete memories. Give each a distinct transition and sound. Keep the ordinary city free of floating health bars and loot markers.

## Experiments and decision points

1. **The shot.** Fixed seed, three rooftop positions near 100, 250 and 500 m, one moving person, smooth optics, range, gravity, travel time, recoil, sound, impact and immediate reset. Check distant detail, streaming, visibility, aim stability and whether a miss is understandable. Can a player learn to lead a shot and want to try again?
2. **The impossible shot.** Toggle slow motion, bullet camera, steering, rain displacement and sound independently. Do they improve control and spectacle without spoiling the angle puzzle?
3. **Somebody is watching.** One counter-sniper with believable reaction time, glint, memory and investigation. Add the AI inspection view. Can a rooftop duel sustain interest for twenty minutes?
4. **The first contract.** Hand-place a routine, two guards, one sniper and a drone. Add briefing, constrained traversal, search, escape and score. Is disappearing as interesting as firing?
5. **Own the night.** One block, night vision, circuit, torches, illumination, rain and thunder. Does the same job admit a different plan?
6. **The run.** Validate seeded positions, sightlines and exits. Introduce alternative objectives, escalating security, banking and local scores. Do players choose another job?
7. **The hunt.** Test adaptation, intelligence sharing, rivals and daily challenges. Can players explain how they were found and exploit the same reasoning next time?

Treat each stage as a decision to continue, revise or stop. Defer interiors, factions, large arsenals and progression economies. The first meaningful milestone is two assassins on distant roofs, each trying to find the other in the rain.
