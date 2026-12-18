// Startup validation of the road traffic settings in data/road-traffic.json.

import { worldgen, roadTraffic, physics } from './config.ts'
import { garage } from './motor-vehicle.ts'
import { chunkSize } from './roads.ts'

/**
 * Throw if any road traffic setting is out of range: every plain number and
 * driving constant must be finite and positive, fractions at most one,
 * cumulative spawn cutoffs ascending, and streaming distances nested.
 */
export function validateTraffic(settings = roadTraffic) {
  const { driving, fleet, spawn_cutoffs: mix, shuttle_body, shelter_target, ...numbers } = settings
  // Cumulative probability cutoffs must ascend within [0, 1].
  const ordered = (...values: number[]) =>
    values.every((v, i) => v >= (values[i - 1] ?? 0) && v <= 1)
  const { minor, major, bay } = mix
  if (
    ![
      ...Object.values(numbers),
      ...Object.values(driving),
      ...Object.values(shuttle_body),
      ...Object.values(shelter_target),
    ].every((v) => Number.isFinite(v) && v > 0) ||
    driving.spring_hz > 6 ||
    driving.drift_grip >= 1 ||
    driving.superbike_pitch_rad >= Math.PI / 4 ||
    driving.rocket_lift_mps2 >= physics.movement.gravity ||
    driving.monster_jump_mps > driving.top_speed_mps ||
    driving.superbike_power * driving.nitro_top_speed_mps > 100 ||
    driving.air_roll_rad_s2 > 4 * Math.PI ||
    driving.stunt_jump_mps < physics.jump.force ||
    driving.stunt_jump_mps > driving.top_speed_mps ||
    driving.stunt_torque_rad_s2 > 12 * Math.PI ||
    driving.body_friction > 1 ||
    driving.impact_roll_gain > 1 ||
    driving.damping_ratio > 1 ||
    driving.track_fraction > 1 ||
    // The spring travel must fit in half the lowest body.
    driving.travel_m > Math.min(...Object.values(fleet).map((size) => size[2])) / 2 ||
    driving.load_transfer > 1 ||
    driving.limp_power > 1 ||
    driving.smoke_damage_fraction >= 1 ||
    driving.blast_car_mps > driving.top_speed_mps ||
    driving.blast_person_mps > driving.top_speed_mps ||
    driving.blast_lift_ratio > 1 ||
    driving.pedestrian_mass_ratio > 1 ||
    driving.pedestrian_lift_ratio > 1 ||
    driving.pedestrian_trip_mps <= settings.stopped_mps ||
    driving.pedestrian_trip_mps >= driving.damage_start_mps ||
    driving.blast_core_m >= driving.blast_radius_m ||
    driving.blast_knockdown_m < driving.blast_core_m ||
    driving.blast_knockdown_m > driving.blast_radius_m ||
    driving.wreck_mps <= driving.damage_start_mps ||
    driving.steer_angle_rad >= Math.PI / 2 ||
    driving.corner_grip_multiplier < 1 ||
    driving.steer_return_seconds > driving.steer_seconds ||
    driving.steer_seconds > driving.steer_fast_seconds ||
    driving.steer_falloff_mps >= driving.top_speed_mps ||
    driving.handbrake_grip > 1 ||
    driving.restitution > 1 ||
    driving.reverse_mps > driving.top_speed_mps ||
    driving.nitro_top_speed_mps <= driving.top_speed_mps ||
    driving.nitro_top_speed_mps > 100 ||
    driving.nitro_launch_multiplier < 1 ||
    driving.nitro_acceleration_mps2 <=
      driving.acceleration_mps2 * driving.nitro_launch_multiplier ||
    !ordered(minor.bike, minor.van, minor.sweeper) ||
    !mix.garage ||
    !ordered(...garage.map((kind) => mix.garage[kind])) ||
    !ordered(major.rescue, major.freight, major.van, major.bike) ||
    !ordered(major.freight, mix.quay_freight) ||
    ![mix.north_south_taxi, mix.east_west_taxi].every((taxi) =>
      ordered(Math.max(major.bike, mix.quay_freight), taxi),
    ) ||
    !ordered(bay.works, bay.fault, bay.stand, bay.loading) ||
    settings.driver_look_up_rad >= Math.PI / 2 ||
    settings.driver_look_down_rad >= Math.PI / 2 ||
    settings.driver_pitch_radians >= settings.driver_look_down_rad ||
    settings.motorway_turn_chance > 1 ||
    settings.motorway_ramp_mps > settings.motorway_speed_mps ||
    settings.motorway_lane_change_m < fleet.bus[0] ||
    settings.street_lane_change_m < Math.max(...Object.values(fleet).map(([length]) => length)) ||
    settings.pull_in_fraction >= 0.5 ||
    settings.wheelbase_fraction > 1 ||
    settings.stop_arrival_tolerance_m > settings.platform_tolerance_m ||
    settings.minimum_parking_length_m > settings.minimum_bay_length ||
    settings.fade_end + settings.spawn_buffer_m >= settings.radius ||
    settings.parked_bike_chance > 1 ||
    !Number.isInteger(settings.capacity) ||
    settings.capacity > 1024 ||
    !Number.isInteger(settings.race_blocks) ||
    settings.race_blocks > 64 ||
    settings.through_lane_fraction >= 1 ||
    settings.bend_lane_fraction >= 1 ||
    settings.reverse_mps > settings.local_mps ||
    settings.feed_seconds > settings.bus_interval_seconds ||
    settings.hint_range < Math.max(settings.boarding_range, settings.platform_radius) ||
    settings.hint_range > settings.fade_start ||
    settings.parking_clearance >= worldgen.roads.minor_width / 2 ||
    !(
      settings.fade_start < settings.fade_end &&
      settings.fade_end + chunkSize <= settings.radius &&
      settings.radius <= worldgen.chunks.load_radius * chunkSize
    ) ||
    Math.max(
      settings.night_density_reduction,
      settings.heavy_speed_fraction,
      settings.sweeper_speed_fraction,
      settings.wet_speed_fraction,
      settings.major_density,
      settings.minor_density,
      settings.parking_chance,
      settings.turn_chance,
      settings.service_chance,
    ) > 1 ||
    // Every build must fit a minor road lane and pass under low structures.
    Object.values(fleet).some(
      ([length, width, height]) =>
        !(
          length > 0 &&
          length <= 10 &&
          width > 0 &&
          width <= (worldgen.roads.minor_width - worldgen.roads.curb_extension) / 2 &&
          height > 0 &&
          height < 5
        ),
    )
  )
    throw RangeError('Invalid traffic settings')
}

validateTraffic()
