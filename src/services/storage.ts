import * as vscode from 'vscode';
import { WorkPackage, Project, Status, User, Activity } from '../api/types';

/**
 * Stores local state for offline capabilities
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

    constructor(private context: vscode.ExtensionContext) {}

    // --- Generic Getters/Setters ---

    private get<T>(key: string, defaultValue: T): T {
        return this.context.globalState.get<T>(key, defaultValue);
    }

    private async set(key: string, value: any): Promise<void> {
        await this.context.globalState.update(key, value);
    }

    // --- Work Packages ---

    /**
     * Cache work packages (map by ID)
     */
    async cacheWorkPackages(wps: WorkPackage[]): Promise<void> {
        const currentCache = this.context.globalState.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {}) || {};
        wps.forEach(wp => {
            currentCache[wp.id] = wp;
        });
        await this.context.globalState.update(StorageManager.KEYS.WORK_PACKAGES, currentCache);
    }

    /**
     * Get a specific work package from cache
     */
    getWorkPackage(id: number): WorkPackage | undefined {
        const cache = this.context.globalState.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {}) || {};
        return cache[id];
    }

    /**
     * Get all cached work packages
     */
    getAllWorkPackages(): WorkPackage[] {
        const cache = this.context.globalState.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {}) || {};
        return Object.values(cache);
    }

    async updateWorkPackage(wp: WorkPackage): Promise<void> {
        const cache = this.context.globalState.get<Record<number, WorkPackage>>(StorageManager.KEYS.WORK_PACKAGES, {});
        cache[wp.id] = wp;
        await this.context.globalState.update(StorageManager.KEYS.WORK_PACKAGES, cache);
    }

    // --- Projects ---

    async cacheProjects(projects: Project[]): Promise<void> {
        await this.context.globalState.update(StorageManager.KEYS.PROJECTS, projects);
    }

    getProjects(): Project[] {
        return this.context.globalState.get<Project[]>(StorageManager.KEYS.PROJECTS, []);
    }

    // --- Statuses ---

    async cacheStatuses(statuses: Status[]): Promise<void> {
        await this.context.globalState.update(StorageManager.KEYS.STATUSES, statuses);
    }

    getStatuses(): Status[] {
        return this.context.globalState.get<Status[]>(StorageManager.KEYS.STATUSES, []);
    }

    // --- Users ---

    async cacheUsers(users: User[]): Promise<void> {
        await this.context.globalState.update(StorageManager.KEYS.USERS, users);
    }

    getUsers(): User[] {
        return this.context.globalState.get<User[]>(StorageManager.KEYS.USERS, []);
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
        return this.context.globalState.get<number>(StorageManager.KEYS.LAST_SYNC);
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
