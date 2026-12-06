import * as vscode from 'vscode';
import { WorkspaceManager } from '../services/workspaces';

/**
 * Configuration Manager for OpenProject extension.
 * Settings such as refresh and notifications stay here.
 * The instance URL and API token live on the active workspace, not in settings.json.
 */
export class ConfigurationManager {
    private context: vscode.ExtensionContext;
    private readonly workspaces: WorkspaceManager;
    /** Legacy secret. Read only while migrating into the first workspace. */
    private static readonly TOKEN_KEY = 'openproject.apiToken';

    constructor(context: vscode.ExtensionContext, workspaces: WorkspaceManager) {
        this.context = context;
        this.workspaces = workspaces;
    }

    /**
     * Legacy instance URL from settings. Workspaces are the source of truth
     * after migration; this remains so the first launch can copy it.
     */
    getInstanceUrl(): string | undefined {
        const config = vscode.workspace.getConfiguration('openproject');
        const url = config.get<string>('instanceUrl');
        return url && url.trim() !== '' ? url : undefined;
    }

    /**
     * Set the OpenProject instance URL
     */
    async setInstanceUrl(url: string): Promise<void> {
        const config = vscode.workspace.getConfiguration('openproject');
        await config.update('instanceUrl', url, vscode.ConfigurationTarget.Global);
    }

    /**
     * Get the API token from secure storage
     */
    async getApiToken(): Promise<string | undefined> {
        return await this.context.secrets.get(ConfigurationManager.TOKEN_KEY);
    }

    /**
     * Set the API token in secure storage
     */
    async setApiToken(token: string): Promise<void> {
        await this.context.secrets.store(ConfigurationManager.TOKEN_KEY, token);
    }

    /**
     * Clear the API token from secure storage
     */
    async clearApiToken(): Promise<void> {
        await this.context.secrets.delete(ConfigurationManager.TOKEN_KEY);
    }

    /**
     * Check if the active workspace has a URL and a token.
     */
    async isConfigured(): Promise<boolean> {
        const active = this.workspaces.getActive();
        if (!active || !active.url) {
            return false;
        }
        const token = await this.workspaces.getToken(active.id);
        return !!token;
    }

    /**
     * Get auto-refresh setting
     */
    getAutoRefresh(): boolean {
        const config = vscode.workspace.getConfiguration('openproject');
        return config.get<boolean>('autoRefresh', true);
    }

    /**
     * Get refresh interval in seconds
     */
    getRefreshInterval(): number {
        const config = vscode.workspace.getConfiguration('openproject');
        return config.get<number>('refreshInterval', 300);
    }

    /**
     * Get notifications enabled setting
     */
    getNotificationsEnabled(): boolean {
        const config = vscode.workspace.getConfiguration('openproject');
        return config.get<boolean>('notifications.enabled', true);
    }

    /**
     * Get notifications poll interval in seconds
     */
    getNotificationsPollInterval(): number {
        const config = vscode.workspace.getConfiguration('openproject');
        const interval = config.get<number>('notifications.pollInterval', 300);
        // Enforce minimum of 60 seconds to avoid excessive API calls
        return Math.max(interval, 60);
    }

    /**
     * Get Git commit message format
     */
    getGitCommitMessageFormat(): string {
        const config = vscode.workspace.getConfiguration('openproject');
        return config.get<string>('gitCommitMessageFormat', 'Refs #{id}: {subject}');
    }

    /**
     * Get comment templates
     */
    getCommentTemplates(): string[] {
        const config = vscode.workspace.getConfiguration('openproject');
        return config.get<string[]>('commentTemplates', []);
    }

    /**
     * Prompt user to configure the extension
     * Prompt user for configuration if not configured
     */
    async promptConfiguration(): Promise<boolean> {
        const configureNow = vscode.l10n.t('Configure Now');
        const later = vscode.l10n.t('Later');
        const configure = await vscode.window.showInformationMessage(
            vscode.l10n.t('👋 Welcome to OpenProject Integration! To get started, you need to configure your OpenProject instance.'),
            configureNow,
            later
        );

        if (configure === configureNow) {
            return this.configureExtension();
        }

        vscode.window.showInformationMessage(
            vscode.l10n.t('You can configure OpenProject later using the "OpenProject: Authenticate" command.')
        );
        return false;
    }

    /**
     * Ask for a URL and token, then write them onto a workspace.
     * Updates the active workspace, or creates one named Default.
     * forceNew always creates another workspace and makes it active.
     */
    async configureExtension(options?: { name?: string; forceNew?: boolean }): Promise<boolean> {
        const active = options?.forceNew ? undefined : this.workspaces.getActive();
        const url = await this.promptInstanceUrl(active?.url);
        if (!url) {
            return false;
        }

        const token = await this.promptApiToken(url);
        if (!token) {
            return false;
        }

        if (active) {
            await this.workspaces.updateUrl(active.id, url);
            await this.workspaces.setToken(active.id, token);
        } else {
            const created = await this.workspaces.add(options?.name?.trim() || 'Default', url, token);
            await this.workspaces.setActive(created.id);
        }

        vscode.window.showInformationMessage(vscode.l10n.t('OpenProject configuration saved successfully!'));
        return true;
    }

    private async promptInstanceUrl(currentUrl?: string): Promise<string | undefined> {
        const url = await vscode.window.showInputBox({
            prompt: vscode.l10n.t('Enter your OpenProject URL'),
            placeHolder: vscode.l10n.t('https://your-instance.openproject.com'),
            value: currentUrl,
            validateInput: (value) => {
                if (!value || value.trim() === '') {
                    return vscode.l10n.t('URL cannot be empty');
                }
                try {
                    new URL(value);
                    return null;
                } catch {
                    return vscode.l10n.t('Please enter a valid URL');
                }
            }
        });

        if (!url) {
            return undefined;
        }
        return url.trim();
    }

    private async promptApiToken(url: string): Promise<string | undefined> {
        const haveToken = vscode.l10n.t('I have my token');
        const openOpenProject = vscode.l10n.t('Open OpenProject');
        const getToken = await vscode.window.showInformationMessage(
            '🔑 You need an API token from OpenProject.\n\n' +
            'To get your token:\n' +
            '1. Go to your OpenProject instance\n' +
            '2. Click your avatar → My Account → Access tokens\n' +
            '3. Create a new API token\n' +
            '4. Copy the token',
            haveToken,
            openOpenProject
        );

        if (getToken === openOpenProject) {
            vscode.env.openExternal(vscode.Uri.parse(url));
            const continueLabel = vscode.l10n.t('Continue');
            const cancelLabel = vscode.l10n.t('Cancel');
            const retry = await vscode.window.showInformationMessage(
                vscode.l10n.t('After getting your token, click "Continue" to proceed.'),
                continueLabel,
                cancelLabel
            );
            if (retry !== continueLabel) {
                return undefined;
            }
        } else if (getToken !== haveToken) {
            return undefined;
        }

        const token = await vscode.window.showInputBox({
            prompt: vscode.l10n.t('Enter your OpenProject API token'),
            placeHolder: vscode.l10n.t('Your API token (will be stored securely)'),
            password: true,
            ignoreFocusOut: true,
            validateInput: (value) => {
                if (!value || value.trim() === '') {
                    return vscode.l10n.t('Token cannot be empty');
                }
                return null;
            }
        });

        if (!token) {
            return undefined;
        }
        return token.trim();
    }
}
