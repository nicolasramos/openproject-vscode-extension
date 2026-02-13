# Change Log

All notable changes to the "OpenProject Integration" extension will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-02-13

### Added

- **Offline Mode**: 
  - Read cached Work Packages and activities without internet connection.
  - Queue comments and status changes while offline; automatically syncs when online.
  - Status Bar indicator for connectivity status.

## [0.1.8] - 2026-02-13

### Added

- **Image Support**: Images in comments/activities are now automatically fetched and displayed inline (including protected attachments).

## [0.1.7] - 2026-02-13

### Added

- **User Mentions**: Mention project members in comments using the `@` button which opens a QuickPick list.

## [0.1.6] - 2026-02-13

### Added

- **File Attachments**: Added ability to upload file attachments to work packages directly from VS Code.
- **Dependencies**: Used `form-data` for reliable multipart uploads.

## [0.1.5] - 2026-02-13

### Added

- **Comment Templates**: Insert predefined responses (e.g., "LGTM") via dropdown in Activity Panel.
- **Documentation**: README translated to English.

## [0.1.4] - 2026-02-13

### Added

- **Git Integration**: New command "Copy to Commit Message" adds formatted work package reference to VS Code SCM.
- **Filtering**: Added "My Tasks" filter toggle button in Projects view to focus on assigned work packages.
- **Configuration**: Added `openproject.gitCommitMessageFormat` setting.

### Fixed

- Fixed "command not found" errors on startup by optimizing activation sequence.
- Resolved "Cannot read properties of undefined" crash during configuration refresh.
- Included missing runtime dependencies in VSIX package.

## [0.1.0] - 2026-02-13

### Added

- Initial release of OpenProject VSCode Extension
- Projects tree view showing all accessible projects
- My Tasks view for quick access to assigned work packages
- Activities panel with full activity history
- Add comments with Markdown support
- Change work package status directly from VSCode
- Open work packages in browser
- Authentication with API token (stored securely)
- Auto-refresh functionality with configurable interval
- Context menu actions for work packages
- Full OpenProject API v3 integration
- Secure token storage using VSCode SecretStorage API

### Features

- 📋 Project explorer with hierarchical work package display
- ✅ Personal task list view
- 💬 Rich activities panel with comments and change history
- 🔄 Status management with visual indicators
- 🔗 Direct browser integration
- ⚙️ Configurable refresh intervals
- 🔐 Secure credential management

[Unreleased]: https://github.com/nicolasramos/openproject-vscode-extension/compare/v0.1.0...HEAD
[0.1.0]: https://github.com/nicolasramos/openproject-vscode-extension/releases/tag/v0.1.0
