import * as vscode from 'vscode';
import { WorkPackage, Project, Status, User } from '../api/types';

/**
 * Stores local state for offline capabilities.
 * Every key is prefixed with the workspace id so work-package ids from two
 * OpenProject instances cannot overwrite each other.
 */
export class StorageManager {
    private static readonly KEYS = {
        WORK_PACKAGES: 'cache.workPackages',
        PROJECTS: 'cache.projects',
        STATUSES: 'cache.statuses',
        USERS: 'cache.users',
        PENDING_ACTIONS: 'queue.pendingActions',
        LAST_SYNC: 'meta.lastSync'
    };

    constructor(
        private context: vscode.ExtensionContext,
        private readonly workspaceId: string
    ) {}

    static workspaceKey(workspaceId: string, base: string): string {
        return `openproject.ws.${workspaceId}.${base}`;
    }

    /**
     * Move the unprefixed cache and offline queue onto a workspace.
     * Used once, when the legacy single instance becomes the Default workspace.
     */
    static async adoptLegacyCache(context: vscode.ExtensionContext, workspaceId: string): Promise<void> {
        for (const base of Object.values(StorageManager.KEYS)) {
            const value = context.globalState.get(base);
            if (value === undefined) {
                continue;
            }
            await context.globalState.update(StorageManager.workspaceKey(workspaceId, base), value);
            await context.globalState.update(base, undefined);
        }
    }

    // --- Generic Getters/Setters ---

    private storageKey(base: string): string {
        return StorageManager.workspaceKey(this.workspaceId, base);
    }

    private get<T>(base: string, defaultValue: T): T {
        return this.context.globalState.get<T>(this.storageKey(base), defaultValue);
    }

    private async set(base: string, value: unknown): Promise<void> {
        await this.context.globalState.update(this.storageKey(base), value);
    }

    // --- Work Packages ---

    /**
     * Cache work packages (map by ID)
     */
    async cacheWorkPackages(wps: WorkPackage[]): Promise<void> {
        const currentCache = this.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {}) || {};
        wps.forEach(wp => {
            currentCache[wp.id] = wp;
        });
        await this.set(StorageManager.KEYS.WORK_PACKAGES, currentCache);
    }

    /**
     * Get a specific work package from cache
     */
    getWorkPackage(id: number): WorkPackage | undefined {
        const cache = this.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {}) || {};
        return cache[id];
    }

    /**
     * Get all cached work packages
     */
    getAllWorkPackages(): WorkPackage[] {
        const cache = this.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {}) || {};
        return Object.values(cache);
    }

    async updateWorkPackage(wp: WorkPackage): Promise<void> {
        const cache = this.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {});
        cache[wp.id] = wp;
        await this.set(StorageManager.KEYS.WORK_PACKAGES, cache);
    }

    // --- Projects ---

    async cacheProjects(projects: Project[]): Promise<void> {
        await this.set(StorageManager.KEYS.PROJECTS, projects);
    }

    getProjects(): Project[] {
        return this.get<Project[]>(StorageManager.KEYS.PROJECTS, []);
    }

    // --- Statuses ---

    async cacheStatuses(statuses: Status[]): Promise<void> {
        await this.set(StorageManager.KEYS.STATUSES, statuses);
    }

    getStatuses(): Status[] {
        return this.get<Status[]>(StorageManager.KEYS.STATUSES, []);
    }

    // --- Users ---

    async cacheUsers(users: User[]): Promise<void> {
        await this.set(StorageManager.KEYS.USERS, users);
    }

    getUsers(): User[] {
        return this.get<User[]>(StorageManager.KEYS.USERS, []);
    }

    // --- Pending Actions (Queue) ---

    async startPendingAction(action: PendingAction): Promise<void> {
        const queue = this.get<PendingAction[]>(StorageManager.KEYS.PENDING_ACTIONS, []);
        queue.push(action);
        await this.set(StorageManager.KEYS.PENDING_ACTIONS, queue);
    }

    async removePendingAction(id: string): Promise<void> {
        let queue = this.get<PendingAction[]>(StorageManager.KEYS.PENDING_ACTIONS, []);
        queue = queue.filter(a => a.id !== id);
        await this.set(StorageManager.KEYS.PENDING_ACTIONS, queue);
    }

    getPendingActions(): PendingAction[] {
        return this.get<PendingAction[]>(StorageManager.KEYS.PENDING_ACTIONS, []);
    }

    // --- Metadata ---

    async updateLastSync(): Promise<void> {
        await this.set(StorageManager.KEYS.LAST_SYNC, Date.now());
    }

    getLastSync(): number | undefined {
        return this.get<number | undefined>(StorageManager.KEYS.LAST_SYNC, undefined);
    }
}

export interface PendingAction {
    id: string;
    type: 'create_wp' | 'update_wp' | 'add_comment' | 'change_status';
    targetId?: number; // WP ID
    payload: any;
    timestamp: number;
    retryCount: number;
}
