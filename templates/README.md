# Presence Template Catalog

This directory contains shareable OpenCode Rich Presence templates.

All accepted templates use the same catalog. There is no official or
community category. Each template credits its author in `template.json`.

If you are an AI agent opening a Pull Request, read `AGENTS.md` in this
directory first. It is the binding contract for template contributions.

## What a template can and cannot change

Discord Rich Presence renders plain text. A template only rewrites the two
lines in the activity card:

- `details`
- `state`

Everything else is fixed by the plugin or the Discord client:

- application name and artwork
- card background, text color, and font
- elapsed timer format

There is no color channel and no markdown. That is why templates are named
after the information they show, never after a color or theme. The validator
rejects color-based ids and names.

## Template layout

Each template lives in its own directory:

```text
templates/
  my-template/
    template.json
```

The directory name must match the template `id`. Do not add any other file.

## Creating a template

Start with an existing `template.json` and change only the metadata and
`presence` object. A template must not contain shell commands, JavaScript,
Discord credentials, or daemon settings. It is data only.

Every template also declares `origin`, which is `human`, `hybrid`, or `ai`. The
catalog shows it as a badge next to the author so a reader knows whether the
wording was designed by a person, tuned from an AI draft, or produced end to
end by a model.

The `presence` object is the section users copy into
`~/.config/opencode/discord-config.json`. A template may also include an
optional `replacements` array, which the copy button ships next to `presence`.
The rest of the metadata is used by the catalog website.

Every template must define all six states, plus `idle` and `home`:

- `Working`
- `Thinking`
- `Typing`
- `Asking`
- `Compaction`
- `Waiting for command`

Each state must render different text. The site preview plays the full
lifecycle, so a state that reads the same as its neighbor looks broken.

Validate the catalog locally:

```bash
npm run validate:templates
npm run site:build
```

## Requesting a template

If you have an idea but do not have a JSON file yet, open the
[template request form](https://github.com/Khip01/opencode-rich-presence/issues/new?template=template-request.yml).
A request does not create a repository file automatically. Only an accepted
template becomes a directory in this catalog after review.

## Contributing a completed template

Add a new template directory and open a Pull Request. The validation workflow
checks the metadata, author information, state coverage, distinct rendered
states, plain-text rules, field length, template variables, and replacement
rules. The GitHub Pages workflow rebuilds the catalog after the change is
merged.

The published catalog is available at:

<https://khip01.github.io/opencode-rich-presence/templates/>
