import * as vscode from 'vscode';

/**
 * Configuration Manager for OpenProject extension
 * Handles reading/writing settings and secure token storage
 */
export class ConfigurationManager {
    private context: vscode.ExtensionContext;
    private static readonly TOKEN_KEY = 'openproject.apiToken';

    constructor(context: vscode.ExtensionContext) {
        this.context = context;
    }

    /**
     * Get the OpenProject instance URL from settings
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
     * Check if the extension is configured
     */
    async isConfigured(): Promise<boolean> {
        const url = this.getInstanceUrl();
        const token = await this.getApiToken();
        return !!url && !!token;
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
    async promptConfiguration(): Promise<void> {
        const configure = await vscode.window.showInformationMessage(
            vscode.l10n.t('👋 Welcome to OpenProject Integration! To get started, you need to configure your OpenProject instance.'),
            vscode.l10n.t('Configure Now'),
            vscode.l10n.t('Later')
        );

        if (configure === 'Configure Now') {
            await this.configureExtension();
        } else {
            vscode.window.showInformationMessage(
                vscode.l10n.t('You can configure OpenProject later using the "OpenProject: Authenticate" command.')
            );
        }
    }

    /**
     * Configure extension with OpenProject URL and API token
     */
    async configureExtension(): Promise<boolean> {
        // Step 1: Get OpenProject URL
        const url = await vscode.window.showInputBox({
            prompt: vscode.l10n.t('Enter your OpenProject URL'),
            placeHolder: vscode.l10n.t('https://your-instance.openproject.com'),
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
            return false;
        }

        // Show instructions for getting API token
        const getToken = await vscode.window.showInformationMessage(
            '🔑 You need an API token from OpenProject.\n\n' +
            'To get your token:\n' +
            '1. Go to your OpenProject instance\n' +
            '2. Click your avatar → My Account → Access tokens\n' +
            '3. Create a new API token\n' +
            '4. Copy the token',
            vscode.l10n.t('I have my token'),
            vscode.l10n.t('Open OpenProject')
        );

        if (getToken === 'Open OpenProject') {
            vscode.env.openExternal(vscode.Uri.parse(url));
            // Ask again after opening
            const retry = await vscode.window.showInformationMessage(
                vscode.l10n.t('After getting your token, click "Continue" to proceed.'),
                vscode.l10n.t('Continue'),
                vscode.l10n.t('Cancel')
            );
            if (retry !== vscode.l10n.t('Continue')) {
                return false;
            }
        } else if (!getToken) {
            return false;
        }

        // Step 2: Get API token
        const token = await vscode.window.showInputBox({
            prompt: vscode.l10n.t('Enter your OpenProject API token'),
            placeHolder: vscode.l10n.t('Your API token (will be stored securely)'),
            password: true,
            validateInput: (value) => {
                if (!value || value.trim() === '') {
                    return vscode.l10n.t('Token cannot be empty');
                }
                return null;
            }
        });

        if (!token) {
            return false;
        }

        // Save configuration
        await this.setInstanceUrl(url);
        await this.setApiToken(token);

        vscode.window.showInformationMessage(vscode.l10n.t('OpenProject configuration saved successfully!'));
        return true;
    }
}
