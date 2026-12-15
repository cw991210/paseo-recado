# Start screen: model grid and skills added on the start screen

Issue: cw991210/issue-board#79 (parent #61). Small change; short design.

## Intent

On a wide window the start screen leaves most of the width empty, while Effort and Permission mode sit below a 30-row model list and need scrolling. Separately, skills are typed by hand on the settings screen, which lets typos in silently (the owner's list already holds `/brainstorming`, whose real name is `superpowers:brainstorming`). The owner wants to choose model, effort and mode on one screen, and to add skills where they are used, with suggestions instead of blind typing.

## Goals

- Effort and Permission mode visible without scrolling on a 1540 px window.
- Skills added from the start screen with autocomplete from the skills an agent actually loaded.
- A name that is not in that list is visibly marked.

## Non-goals

- Shortening or curating the model list (owner: "no"). It still follows Paseo's `shownModels` and "More models".
- Changing the phone layout beyond what the grid gives at narrow width.

## Anti-goals

- Blocking a skill just because no list is known yet, or because it belongs to a provider whose list we did not read.
- Shipping the owner's skill names as code defaults (Recado is going public, #66).

## Approaches considered

Layout (owner picked B, then responsive columns):
- A. Two columns: models left, effort/mode/extra/prompt right. Everything visible, but splits the form.
- **B. Model list as a responsive grid (1/2/3 columns by width).** Picked: keeps one reading order, shrinks the list to about a third on a wide window.
- C. Move effort/mode above the models. Leaves the width empty and puts effort above the model it depends on.

Skill entry (owner picked placement C with input style B):
- A. Pick only from the list. Safe, but blocks names the list lacks.
- **B. Autocomplete, typed names allowed after a warning.** Picked for the input.
- **C. Add on the start screen instead of settings.** Picked for placement.
- Persistence: **added skills stay as chips** (picked) vs. one-off use plus a "recent" row.

## Design (as decided)

1. **Grid.** In the full form, each provider group's model radios lay out in `n` columns: 1 below a narrow breakpoint, 2 at medium width, 3 on wide windows (1000 px → 2, 1540 px → 3; exact breakpoints are the builder's, chosen so the longest shown name never truncates). Group headings and "More models" stay as today.
2. **Add on the start screen.** The skill row ends in a "+ Add skill" chip. It opens a text field with a suggestion list matching name and description. Choosing a suggestion adds the chip. Enter on a typed name not in the list shows a warning ("not in the skills Claude reported") with "Add anyway".
3. **Persistence.** Added skills are saved on the host (the existing `settings.skills` list) and reappear as chips. Each chip has ✕ to remove it. Tap order still sets the prompt order. Chips whose name is missing from a known list show ⚠.
4. **Settings screen.** The skill list editor is removed; existing saved skills carry over unchanged (same setting, so no migration).

## Builder's calls (made by the agent, owner may correct)

- **Where the list comes from:** `agent.commands()` from the Paseo client SDK (entries with `kind: "skill"`), read from a live agent and cached on the host with the time it was read. With no cache yet, there are no suggestions and no warnings: typed names are accepted as today.
- **Reorder** (up/down) goes away with the settings editor; prompt order comes from tap order.
- Server validation (`SKILL_NAME`, no repeats) is unchanged.

## Left to the builder

Which live agent to ask and when to refresh the cache; breakpoints; keyboard handling in the suggestion list; how the add field behaves while starting (disabled, like the chips, per #60).

## Verification

Before/after renders at 1540, 1000 and 390 px in Paseo (see the dev loop in the Recado memory notes); tests for the suggestion filter, the warning rule and persistence.

## Changed while building #81 (owner, 2026-12-15)

- The skill list comes from every provider, not Claude only: the newest unarchived agent of each provider is asked, and the answers are joined into one list, whatever model the form has picked (picking a model must not change which chips show ⚠, since skills sit above the model list). A provider that does not answer keeps its last list. Warning copy: "Not in the skills your agents reported."
- A skill added with "+ Add skill" is also chosen for this start.
- Plugin servers cannot write settings, so the server RPC returns only the fresh answers and the start screen saves the cache. The cache keeps names per provider and one description per name, cut to 120 characters (about 100 KB instead of 450 KB for three providers).
