# Security

## Supported version

Only the latest commit on `main` gets fixes. Please check that the problem is still there before you report it.

## Reporting a problem

Please report it privately, not in an issue or pull request: open the **Security and quality** tab of this repository and choose **Report a vulnerability**. Only the maintainer sees the report.

Say what an attacker can do, how to reproduce it and which commit you tried. Do not include real passwords, keys or other people's data.

This is a household project that one person maintains in their spare time, so there is no promised response time and no reward.

If somebody got into your own installation, start with [After a break-in](https://lucio-orlando.github.io/tellerwoche/safety.html#break-in).

## Scope

In scope is everything in this repository: the app, its container setup and its backup and restore scripts. Most relevant are ways to

- get in without an account, or around two-factor sign-in or the [limits when signing in](https://lucio-orlando.github.io/tellerwoche/safety.html#limits),
- reach the data of another household, or do what only an administrator may,
- make the server fail or reach into its network with a recipe page, a picture or other input,
- get passwords, tokens or personal data into logs, alerts by email, backups that others can read, or an outside service.

Out of scope are problems of an installation that does not follow [the guide](https://lucio-orlando.github.io/tellerwoche/), weaknesses of other software without a way to use them here, and tests against installations that are not your own.
