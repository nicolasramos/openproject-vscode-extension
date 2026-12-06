import * as vscode from 'vscode';
import { randomUUID } from 'crypto';
import { NotificationService } from './notificationService';
import { StorageManager } from './storage';

/**
 * One OpenProject instance the user can switch to.
 * The API token is stored separately in Secret Storage.
 */
export interface WorkspaceProfile {
    id: string;
    name: string;
    url: string;
}

/**
 * Legacy URL and token used before workspaces existed.
 * Only read while migrating into the first workspace.
 */
export interface LegacyCredentialStore {
    getInstanceUrl(): string | undefined;
    getApiToken(): Promise<string | undefined>;
    clearApiToken(): Promise<void>;
}

/**
 * Workspace list and per-workspace API tokens.
 * globalState holds id, name, and url. Tokens never go into settings.json.
 */
export class WorkspaceManager {
    static readonly LIST_KEY = 'openproject.workspaces';
    static readonly ACTIVE_KEY = 'openproject.activeWorkspaceId';

    constructor(private readonly context: vscode.ExtensionContext) {}

    list(): WorkspaceProfile[] {
        const stored = this.context.globalState.get<WorkspaceProfile[]>(WorkspaceManager.LIST_KEY, []);
        return stored
            .filter(workspace =>
                !!workspace &&
                typeof workspace.id === 'string' &&
                typeof workspace.name === 'string' &&
                typeof workspace.url === 'string'
            )
            .map(workspace => ({ ...workspace }));
    }

    getActive(): WorkspaceProfile | undefined {
        const id = this.context.globalState.get<string>(WorkspaceManager.ACTIVE_KEY);
        if (!id) {
            return undefined;
        }
        return this.list().find(workspace => workspace.id === id);
    }

    async setActive(id: string | undefined): Promise<void> {
        await this.context.globalState.update(WorkspaceManager.ACTIVE_KEY, id);
    }

    tokenKey(id: string): string {
        return `openproject.token.${id}`;
    }

    async getToken(id: string): Promise<string | undefined> {
        const token = await this.context.secrets.get(this.tokenKey(id));
        return token && token.trim() !== '' ? token : undefined;
    }

    async setToken(id: string, token: string): Promise<void> {
        await this.context.secrets.store(this.tokenKey(id), token);
    }

    async deleteToken(id: string): Promise<void> {
        await this.context.secrets.delete(this.tokenKey(id));
    }

    async add(name: string, url: string, token: string): Promise<WorkspaceProfile> {
        const profile: WorkspaceProfile = {
            id: randomUUID(),
            name: name.trim(),
            url: this.normalizeUrl(url)
        };
        await this.context.globalState.update(WorkspaceManager.LIST_KEY, [...this.list(), profile]);
        await this.setToken(profile.id, token.trim());
        return profile;
    }

    async updateUrl(id: string, url: string): Promise<void> {
        const next = this.list().map(workspace =>
            workspace.id === id ? { ...workspace, url: this.normalizeUrl(url) } : workspace
        );
        await this.context.globalState.update(WorkspaceManager.LIST_KEY, next);
    }

    async rename(id: string, name: string): Promise<void> {
        const next = this.list().map(workspace =>
            workspace.id === id ? { ...workspace, name: name.trim() } : workspace
        );
        await this.context.globalState.update(WorkspaceManager.LIST_KEY, next);
    }

    async remove(id: string): Promise<void> {
        const next = this.list().filter(workspace => workspace.id !== id);
        await this.context.globalState.update(WorkspaceManager.LIST_KEY, next);
        await this.deleteToken(id);
        if (this.context.globalState.get<string>(WorkspaceManager.ACTIVE_KEY) === id) {
            await this.setActive(undefined);
        }
    }

    /**
     * When no workspace exists yet, copy the legacy instance URL and API token
     * into a workspace named Default and stop using that pair as the source of truth.
     */
    async migrateLegacyIfNeeded(legacy: LegacyCredentialStore): Promise<void> {
        if (this.list().length > 0) {
            await this.repairActiveSelection();
            return;
        }

        const url = legacy.getInstanceUrl();
        const token = await legacy.getApiToken();
        if (!url || !token) {
            return;
        }

        const profile = await this.add('Default', url, token);
        await this.setActive(profile.id);
        await legacy.clearApiToken();
        await StorageManager.adoptLegacyCache(this.context, profile.id);
        await NotificationService.adoptLegacyState(this.context, profile.id);
    }

    private async repairActiveSelection(): Promise<void> {
        if (this.getActive()) {
            return;
        }
        const workspaces = this.list();
        if (workspaces.length > 0) {
            await this.setActive(workspaces[0].id);
        }
    }

    private normalizeUrl(url: string): string {
        return url.trim().replace(/\/$/, '');
    }
}
