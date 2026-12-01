# Ampere API — change report v2.3.0 → v2.5.0

_Generated from a structural diff of the OpenAPI spec (`/api/v2-json`) between the
previously vendored v2.3.0 snapshot and the live v2.5.0 release. Purpose: surface
**every** contract change — including ones that never made the human-written
changelog — so API clients can react before an unnoticed change breaks them._

> **Scope note.** We hold no archived spec for **v2.4.0**, so changes cannot be
> attributed to a specific minor version — every item below happened somewhere in
> the `2.3.0 → 2.5.0` range.

Legend: 🟢 additive / safe · 🟡 review (contract change) · 🔴 likely-breaking

---

## 1. Breaking changes — 🔴

| Schema | Change | Impact |
|---|---|---|
| `UserGroupDto` | **`groupKind` removed** (was required, enum `PARTNER` \| `CURTAILMENT_POOL`). Replaced by two required booleans: `steerable` ("flex schedules can be sent for this group; at most one steerable group may be active per address") and `aggregatable` ("flex, aggregation and latest readings are reachable for this group"). | Any client branching on `groupKind === 'CURTAILMENT_POOL'` silently stops matching. Use `steerable` instead. |
| `UserDto`, `JwtWithUserDto` | `role` enum replaced: `user` \| `admin` \| `extendeduser` → `admin` \| `read_p1_user` \| `extended_user` \| `flex_dispatch` \| `flex_management` \| `support` \| `read_user`. Default `user` dropped. | Clients comparing against the old role names (`extendeduser`, `user`) no longer match. The spec description now carries a role → permission matrix, and each endpoint names its required permission and roles. |

---

## 2. New endpoints (8) — 🟢

**Address management** (permission `ADDRESS_MANAGEMENT`; roles `extended_user`, `flex_management`)
- `POST   /api/v2/addresses` — Create an address.
- `GET    /api/v2/addresses/{address_uuid}` — Get an address.
- `PATCH  /api/v2/addresses/{address_uuid}` — Modify an address.

**Address access grants** (same permission)
- `GET    /api/v2/addresses/{address_uuid}/access` — List access grants on an address.
- `POST   /api/v2/addresses/{address_uuid}/access` — Grant a customer (`sub`) access with role `admin` \| `guest`. The customer must already exist; the role is required, never defaulted.
- `PATCH  /api/v2/addresses/{address_uuid}/access/{sub}` — Change a customer's access level.
- `DELETE /api/v2/addresses/{address_uuid}/access/{sub}` — Revoke a customer's access.

**Group-wide solar inverters** (permission `READ_SOLAR_DATA`)
- `GET /api/v2/groups/{group_uuid}/solar-inverters` — Every inverter across every address in a group, in one paginated call (`limit` ≤ 1000). Returns `GroupSolarInverterDto`: `addressUuid`, `inverterUuid`, `brand`, `connectionType` (`local` \| `cloud`), `lastDataAt`.

**New schemas (21):** `AddressDto`, `AddressLocationDto`, `AddressAppliancesDto`, `AddressTermsDto`,
`CreateAddressDto` (+ `Location`/`Appliances`/`Terms`), `UpdateAddressDto` (+ `Location`/`Appliances`/`Terms`),
`AddressAccessDto`, `PaginatedAddressAccessDtoResponse`, `GrantAddressAccessDto`, `UpdateAddressAccessDto`,
`GroupSolarInverterDto`, `PaginatedGroupSolarInverterDtoResponse`, `GroupSmartMeterDto`,
`PhaseCurrentDto`, `PhaseVoltageDto`.

No endpoints were **removed**. Removed schemas: `PaginatedResponse`, `DateTime` (see §5).

---

## 3. New optional query parameters — 🟢

| Endpoint | Parameter | Notes |
|---|---|---|
| `GET …/smart-meters/{id}/interval/electricity` | `timezone` | IANA zone (e.g. `Europe/Amsterdam`) for bucket alignment and response timestamps. |
| `GET …/smart-meters/{id}/interval/gas` | `timezone` | Same. |
| `GET …/solar-inverters/{id}/interval/production` | `timezone` | Same. Recommended for any range spanning a DST change — without it, daily+ buckets follow the `fromDate` offset and do not observe DST. |
| `GET …/solar-inverters/{id}/production-forecast` | `forecast_type` | Filter to one forecast type (e.g. `solar_hindcast_15min_900`). Omit for all types (prior behaviour). |

---

## 4. New / changed response fields — 🟡

| Schema | Change |
|---|---|
| `GroupAddressDto` | New required, nullable `smartMeter` (`GroupSmartMeterDto`: `identifier`, `lastSentAt` — when the meter last reported on its live P1 stream). |
| `GroupSparkyDto` | New required `connectedAt`, `createdAt`, and nullable `disconnectedAt`, `updatedAt`. |
| `SolarInverterDto` | New nullable `disconnectedAt`. |
| `SmartMeterGasReadingDto` | `delivery` is now **nullable**. |
| `ChargerProductionReadingDto`, `SolarInverterProductionReadingDto` | `current` / `voltage` changed from an opaque `object` to `PhaseCurrentDto` / `PhaseVoltageDto` (structured per phase). |

---

## 5. Type corrections — 🟢 (wire format unchanged)

**`DateTime` wrapper removed.** Every field that referenced the opaque `DateTime`
schema is now a plain `string(date-time)`: `time` / `date` on `Elec15MinDto`,
`Elec1DayDto`, `Elec1MonthDto`, `Gas15MinDto`, `Gas1DayDto`, `Gas1MonthDto`,
`SmartMeterEnergyReadingDto`, `SmartMeterGasReadingDto`, `CreateScheduleDto`,
`ScheduleDto`, `CreateGroupFlexScheduleDto`, `GroupFlexScheduleDto`,
`SolarInverterFlexScheduleDto` (plus their `createdAt` / `updatedAt`).

**`string` → proper scalar:**
- `VehicleChargeDto`: `isFullyCharged`, `isPluggedIn`, `isCharging` → `boolean`; `batteryLevel`, `range`, `batteryCapacity`, `chargeLimit`, `maxCurrent` → `number`
- `ChargerChargeStateDto`: `isPluggedIn`, `isCharging` → `boolean`; `chargeRate`, `maxCurrent` → `number`
- `HvacTemperatureStateDto`: `currentTemperature` → `number`; `isActive` → `boolean`

**`integer` → `number`** (fractional values now allowed): `groupGridTargetKw`,
`addressGridTargetW`, `solarInverterCapacityPercentage` (flex schedules),
`powerlimit` (schedules), `whSum` (all forecast intervals).

---

## 6. Spec regressions — 🔴 (spec bug, not a contract change)

The 8 `brand` / `whSum` regressions reported for v2.3.0 are **fixed** in v2.5.0.
The same bug now shows up in the **new** schemas: these fields are declared
`type: object` although their `example` (and the runtime value) is a string.

| Schema | Fields |
|---|---|
| `GroupSolarInverterDto` | `brand` |
| `AddressDto` | `contractType` |
| `AddressLocationDto` | `houseNumberAdd`, `country` |
| `AddressTermsDto` | `docVersion` |
| `AddressAccessDto` | `sub`, `email`, `firstName`, `lastName`, `fullName` |

The Developer Playground normalizes these on spec pull (`scripts/pull-spec.mjs` →
`normalizeSchema`). **Ampere API team:** the serializer issue behind the v2.3.0
regressions is still present for new nullable string fields.

---

## How this report was produced

1. `npm run api:pull` fetches the live spec into `openapi.json`.
2. The v2.3.0 baseline is the previously vendored `openapi.json` (git history).
3. A structural diff compares paths, operations, parameters, request/response
   bodies, and every schema property (type, format, nullability, enum, required).
   §6 compares the raw upstream spec against the normalized one.
