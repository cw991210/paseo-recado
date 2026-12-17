# Recado

Recado brings your GitHub issues into [Paseo](https://paseo.sh/), where you run coding agents from your phone or desktop. See what's blocking other work and start an agent right from the issue.

![Repository and label filters above a dependency tree. Start here marks Add CSV export, with two blocked issues beneath it.](docs/images/issues.png)

*The weekly sales report and the export docs both need the CSV export in #42.*

## Why I built it

I keep my tickets in GitHub Issues because I don't want a second tracker to maintain. With work spread across several repositories, I kept asking myself, "Which issue is holding up the most work?"

GitHub already records which issues block each other. I wanted those links next to the controls I use to start an agent, so I built a plugin for Paseo. Now I can pick a task and choose the skills for it without switching apps.

## From issue to agent

In the example above, **unblocks 2** means two issues depend on #42. Recado follows chains of dependencies in the filtered list and marks an unblocked issue with the highest count as **Start here**. Change the repository or label filter and the marker can move or disappear. I still decide what's urgent.

Open an unblocked issue and tap **Start agent**. Pick a skill if you want one, check the model and permissions, then tap **Start**. If the agent needs a decision, open **Waiting on you** and tap its question to reply in Paseo.

<p>
  <img src="docs/images/start.gif" width="395" alt="Opening orders #42, selecting /implement and starting the agent in the orders project.">
  <img src="docs/images/waiting.png" width="395" alt="Waiting on you shows the agent's question. Should the CSV include archived orders?">
</p>

*In this sample project, I pick my `/implement` skill for issue #42. The simulated agent asks, "Should the CSV include archived orders?"*

## Install

Use Paseo 0.21.1 or later on both the app and the daemon. On the Mac or Linux machine running the daemon, make sure Git is available at `/usr/bin/git` and install the [GitHub CLI](https://cli.github.com/).

Paseo plugins run without a sandbox on the daemon machine. If you trust the plugins on that host, turn on **Settings → Plugins → Enable plugins**.

Check your GitHub.com account with `gh auth status`. If needed, run `gh auth login`. Then install Recado on the same machine.

```sh
paseo plugin add git:cw991210/paseo-recado
```

Open **Recado** in Paseo's sidebar. You'll see open issues assigned to the signed-in GitHub account.

To start an agent, set up a provider in Paseo and add the repository as a Paseo project. Recado matches the project by its GitHub.com `origin`. If the project is missing, open an issue and tap **Add to Paseo**. Pick a matching checkout if Recado finds one, or choose where to clone the repository.

## Settings

- On the start screen, choose a model, effort and permission mode from the options your provider offers. Recado remembers your last choices.
- Use **Add skill** to save a name like `implement` for a skill your agent already has. The first search result is highlighted. Use ↑ or ↓ to move and Enter to add it. Press ↑ above the first result to use the typed name, or Esc to close.
- Tap skills to select or deselect them. **Sent in this order** shows the prompt order, initially the order you tapped. Your provider and setup determine whether the agent loads any skills after the first.
- Tap **Edit** to drag the numbered skills into prompt order or rearrange the saved list independently. Use × to remove a saved skill and **Done** to return to selection.
- In **Settings → Recado**, change the label that puts an issue in **Waiting on you**. It defaults to `waiting-on-user`. Questions and permission requests from agents linked to issues appear there too.

## Limits

GitHub search returns up to 1,000 open issues. Recado warns you when there are more. It reads up to 20 of GitHub's **Blocked by** links per issue, so counts can miss dependencies beyond that limit or outside the filtered list.
