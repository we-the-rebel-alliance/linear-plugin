# Release

Releases are tags, not npm packages. A consumer pins the tag:

```sh
opencode plugin add github:we-the-rebel-alliance/linear-plugin#v0.0.10
```

## Cutting a release

A release is prepared in one pull request, `chore(release): prepare vX.Y.Z`, with:

- the version in `package.json` and `package-lock.json`;
- the `CHANGELOG.md` section;
- `npx plugin-kit docs` if the manifest changed.

The owner pushes the tag after `master`'s CI passed. The release workflow calls the organisation's reusable plugin
release at `df619fa03ec7fcd69cf0c415170edc204c6418b9`, which then:

1. checks that the tag is on `master` and names the package's version;
2. runs plugin-kit's conformance check against the committed `dist/` and packs the tarball;
3. writes `SHA256SUMS` with bare file names and checks the files against it, so `sha256sum -c SHA256SUMS` passes in the
   folder a person downloads;
4. creates a non-draft GitHub Release with the tarball, `conformance.json` and `SHA256SUMS`.

Releases are unsigned by default (decision 0034); the sums are the check. Only the owner decides a release; an agent
never pushes a tag on its own.

## The version line

While the plugin is `0.x`, a minor release may break. Only the latest release is supported, and the security policy says
so.
