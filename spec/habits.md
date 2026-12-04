# Habit numbers contract

What every client shows for a habit: `due`, `streak`, `best_streak`, `rate_30`, `total`.
Authority: `docs/habits.md` §3.3. The wire properties are in `spec/object.md` (Habits). These
numbers are **computed when shown and never stored**; the same object and the same `today` give
the same numbers on every platform.

Tests: `fixtures/habits/*.json`, run by Kotlin (`HabitMath`), web (`src/state/habits.ts`) and
desktop (`qml/HabitMath.qml`, through `yaop --selftest`).

## Input

- The habit's `properties` (wire form).
- `today`: the **journal day** `YYYY-MM-DD` (local time zone and "the day starts at…", product
  §20). The client works it out; the rules below only see the date.

## Reading the properties

| Value | Rule |
|---|---|
| kind | `habit_kind`, default `check` |
| goal | `habit_goal` if a number > 0, else 1 |
| freq | `habit_freq`, default `daily` |
| days | `habit_days` strings (`mon`…`sun`); missing or empty = all seven |
| times | `habit_times` if a number: `max(1, floor(n))`; else 3 |
| start | first 10 characters of `habit_start` (a date), or none |
| state | `habit_state`, default `active` |

Record of day `d` = `properties["d:" + d]`.

- **Met day**: kind `check` → the record is `true`; kind `count` / `time` → the record is a
  number ≥ goal. Any other value (a `true` on a count habit, a partial amount) is not met.
- **Skip day**: the record is `"skip"`.
- **Scheduled day**: `d ≥ start` (when there is a start) and, with freq `weekdays`, the weekday
  of `d` is in days. Other freqs schedule every day.
- **First day**: start, or when there is none, the earliest `d:` key (any value). No start and
  no record = no history: `streak`, `best_streak`, `rate_30` and `total` are 0.
- **Counted day**: scheduled, `first ≤ d ≤ today`.

`habit_state` only decides `due`. Pause history is not recorded, so the other numbers are
computed on the schedule as if the habit were active.

## `due`

`state == "active"` and `today` is scheduled. `per_week` / `per_month` are flexible: every
scheduled day is due.

## Periods

| freq | period | target |
|---|---|---|
| `daily`, `weekdays` | one day | 1 |
| `per_week` | ISO week, Monday–Sunday | times |
| `per_month` | calendar month | times |

A period is judged on its counted days (so days after `today` never count): `met` = met days,
`skips` = skip days.

1. `met ≥ target` → **met**.
2. The period that contains `today` → **open** (it adds when met, never breaks).
3. No counted day, or `met + skips ≥ target` → **rest** (neither adds nor breaks).
4. Otherwise → **missed**.

## `streak`

Walk periods from the one containing `today` backwards while the period ends on or after the
first day: met → +1; rest/open → go on; missed → stop.

## `best_streak`

Walk periods from the one containing the first day forward to the one containing `today`:
met → `run + 1` (best = max); missed → `run = 0`; rest/open → nothing. Always ≥ `streak`.

## `rate_30` (integer percent)

Over the 30 days `today − 29 … today`, take counted days that are not skip days; `today` is
taken only when it is met. `den` = how many, `met` = how many are met days.

- `den == 0` → 0.
- `daily`, `weekdays`: `100 × met / den`.
- `per_week`: `100 × met × 7 / (den × times)`; `per_month`: `100 × met × 30 / (den × times)`.

Capped at 100 and rounded half up to an integer.

## `total`

Number of counted days that are met.

## Fixture shape

```json
{ "name": "…", "habit": { "properties": { … } },
  "checks": [ { "today": "YYYY-MM-DD", "due": true, "streak": 0, "best_streak": 0,
                "rate_30": 0, "total": 0 } ] }
```
