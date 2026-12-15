Recado groups your assigned GitHub issues by repository in Paseo. Filter by repository or label to see which tasks depend on each other. **Start here** suggests an unblocked issue based on how many other tasks in the filtered list depend on it, directly or indirectly.

Open an issue to read the discussion and start a coding agent in the matching Paseo project. **Waiting on you** collects agent questions, permission requests and issues with a label you choose. Open an agent to reply or check its work.

## Setup

Use Paseo 0.21.1 or later on the app and daemon. On the Mac or Linux machine running the daemon, you need Git at `/usr/bin/git` and the GitHub CLI (`gh`) signed in to GitHub.com.

On that host, turn on **Settings → Plugins → Enable plugins**. To start agents, configure a provider in Paseo and add each repository as a Paseo project with a matching GitHub.com `origin`. On the issue page, **Add to Paseo** lets you pick a checkout Recado finds or clone the repository into a folder you choose.

## Settings and limits

On the start screen, choose skills, a model, effort and a permission mode. Recado remembers your last selection. Save skills your agent already has. Recado sends their names in the prompt. Support for skills after the first depends on your provider and setup. Change the default `waiting-on-user` label in **Settings → Recado**.

GitHub search returns up to 1,000 open issues assigned to you. A warning appears if more issues match. Recado reads up to 20 **Blocked by** links per issue from GitHub. Dependencies outside that set or the filtered list may be missing from the counts.
