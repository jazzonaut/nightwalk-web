# Night Arcade

[Watch the 31-second tour](skywalks/ride.mp4) · [Street-level changes and artwork](after-dark.md)

![Looking south from the avenue at the lift and stair signs](skywalks/entrance.jpg)

## Find the entrance

From the default start, wait until your feet touch the pavement. Press **V** to switch off flight and jetpack thrust. The HUD points to the nearest lift, about 47 metres away. **L** gives the same bearing when you're away from a lift.

Follow the avenue west for about 43 metres, then turn south into the pedestrian street under the amber **Ember Market** sign. The **Night Arcade** sign hangs above the booths on the first landing. Keep left of the street furniture. The cyan lift is on your left at x −42.5, z 24.25. The amber stairs are on your right.

## Take the long way up

1. **Street to Market, 8 m.** Enter the stairs at x −54.6, z 22.75. Turn back at the half landing. At the top, walk toward the lanterns and press **X** near a booth to sit or stand.
2. **Market to Skywalk, 16 m.** Catch the up escalator alongside the stairs. Stand still and watch the street fall away. At the top turn onto the covered walkway. The next pair of stairs also reaches this level and works in both directions.
3. **Across the junction.** Follow the cyan lights south to the second landing at x −48, z 66. Look down through the sides as you cross the road. Call the second lift with **L**, step inside, choose Street with **K** or the wheel and press **L** to depart.
4. **Up to the roof, 128.75 m.** Return north along the street to the original lift. Choose Roof. Look left toward the stairs as the car rises. Walk out, turn left and cross the short bridge to the neighbouring building. Stepping onto the roof counts as reaching its existing site.

Press **V** again on the ground to restore flight and jetpack controls. All three new keys can be rebound in Settings → Controls.

## Night market on the bridge

[Watch the 19-second walk through the market](skywalks/night-market.mp4)

From the first lift, choose **Skywalk (16 m)**. Walk south along the covered passage, past the top of the escalator to x −48, z 49. The new shops are on this bridge, one level above the **Market** café.

| Before                                                          | Now                                                                      |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| ![Covered bridge without the shops](skywalks/bridge-before.jpg) | ![New side balconies and projecting shop signs](skywalks/bridge-now.jpg) |

**Night Ramen** is on the right as you approach from the north. Look for the lanterns, stacked bowls and shelves of sauces. **Side B** on the left has a turntable, speakers and crates of records. Watch a customer turn off the bridge to browse, or sit on either bench to see people passing. The stalls are ambient scenes. There is no purchase menu.

| Night Ramen                                                    | Side B                                               |
| -------------------------------------------------------------- | ---------------------------------------------------- |
| ![Cook and customers at the ramen counter](skywalks/ramen.jpg) | ![Record seller and customers](skywalks/records.jpg) |

## Finding the controls

A short prompt appears when you start walking. Press **Esc** at any time during normal play to see your current walking, lift, bench, camera and HUD keys. Select **Controls & help** for the full guide and key bindings. Nearby seats and lifts show the actions available where you're standing. Press **H** if you previously hid the HUD.

## What ties the levels together

The sign over the street uses the district emblem from the shops. Lift signs stay cyan and stair signs stay amber in every district. Compare the steam emblem here with the cyan express lines in Northline and the violet flower in Iris Court. On the upper walkway, the markers follow the district colour and the ceiling lamps follow the bridge trusses. The roof planters use the same foliage as the residential balconies.

| Ember Market                           | Northline                                 | Iris Court                          |
| -------------------------------------- | ----------------------------------------- | ----------------------------------- |
| ![Steam emblem](skywalks/entrance.jpg) | ![Express emblem](skywalks/northline.jpg) | ![Flower emblem](skywalks/iris.jpg) |
| x −48, z 11                            | x 192, z 10                               | x −48, z 56                         |

All three views face south from street level with the Default preset.

## Elsewhere in the city

Stations recur on suitable north–south pedestrian streets. A pair of neighbouring stations can share a covered bridge and ascending escalator. Where the west building has a suitable roof edge, the top stop follows its actual height. Other stations end at a 24 m lookout. The signed stairs at stations are walkable. Wall-mounted fire escapes elsewhere remain decorative.

## Configuration

The skywalk layout in `data/worldgen.json` sets the minimum street length, maximum eligible roof height, rise per level and tread count per flight. Each climb uses two 8 m flights. The escalator covers the same height over 16 m. The lift settings in `data/gameplay.json` control cruise speed, acceleration time, door time and escalator travel speed along the street. Short lift trips shorten the acceleration ramp to fit the distance.

- Street length threshold 32–42 m. Level rise 7–9 m. Roof limit between three rises and 160 m.
- Use 12–32 whole treads per flight. Each step must rise less than the player radius.
- Lift speed must be positive and below 20 m/s. Door travel takes 0.25–5 s. Acceleration takes up to 4 s.
- Escalator speed must be positive and at most half the walking speed.
