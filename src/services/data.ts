import * as vscode from 'vscode';
import { OpenProjectClient } from '../api/client';
import { StorageManager, PendingAction } from './storage';
import { NetworkManager } from './network';
import { WorkPackage, Project, Status, User, Activity } from '../api/types';

export class DataService {
    constructor(
        private client: OpenProjectClient,
        private storage: StorageManager,
        private network: NetworkManager
    ) {
        // Listen to network changes to sync
        this.network.onStatusChange(online => {
            if (online) {
                this.syncPendingActions();
            }
        });
    }

    // --- Projects ---
    async getProjects(): Promise<Project[]> {
        if (this.network.isOnline) {
            try {
                const projects = await this.client.getProjects();
                await this.storage.cacheProjects(projects.elements);
                return projects.elements;
            } catch (e) {
                console.warn('Failed to fetch projects, returning cache', e);
            }
        }
        return this.storage.getProjects();
    }

    // --- Statuses ---
    async getStatuses(): Promise<Status[]> {
        if (this.network.isOnline) {
            try {
                const statuses = await this.client.getStatuses();
                await this.storage.cacheStatuses(statuses);
                return statuses;
            } catch (e) {
                console.warn('Failed to fetch statuses', e);
            }
        }
        return this.storage.getStatuses();
    }

    // --- Users ---
    async getProjectUsers(projectId: number): Promise<User[]> {
        // Users can be project specific. 
        // For simplicity, we might cache all users in one bucket or we need per-project cache.
        // StorageManager currently has one 'users' list.
        // Let's assume we fallback to global user cache or fetch fresh.
        if (this.network.isOnline) {
            try {
                const users = await this.client.getProjectUsers(projectId);
                await this.storage.cacheUsers(users); // This overwrites global cache
                return users;
            } catch (e) {
                console.warn('Failed to fetch users', e);
            }
        }
        return this.storage.getUsers();
    }

    // --- Work Package & Activities ---

    async getWorkPackage(id: number): Promise<WorkPackage | undefined> {
        let wp = this.storage.getWorkPackage(id);
        
        if (this.network.isOnline) {
            try {
                const fresh = await this.client.getWorkPackage(id);
                await this.storage.updateWorkPackage(fresh);
                wp = fresh;
            } catch (e) {
                console.warn('Failed to fetch fresh WP, returning cache', e);
            }
        }
        return wp;
    }

    async getWorkPackageActivities(id: number): Promise<Activity[]> {
        if (this.network.isOnline) {
            return this.client.getWorkPackageActivities(id);
        }
        // TODO: Implement activity caching
        return [];
    }

    // --- Actions ---

    async changeStatus(wpId: number, statusId: number, lockVersion: number): Promise<void> {
        if (this.network.isOnline) {
            await this.client.updateWorkPackage(wpId, {
                lockVersion,
                _links: { status: { href: `/api/v3/statuses/${statusId}` } }
            });
            return;
        }
        // Queue status change
        // We store lockVersion, but it might be stale when syncing. 
        // Sync logic should probably fetch fresh lockVersion if possible, or try with stored one.
        await this.queueAction({
            id: this.generateId(),
            type: 'change_status',
            timestamp: Date.now(),
            targetId: wpId,
            payload: { statusId, lockVersion },
            retryCount: 0
        });
        vscode.window.showInformationMessage('You are offline. Status change queued.');
    }

    async addAttachment(wpId: number, filePath: string): Promise<void> {
        if (this.network.isOnline) {
            await this.client.addAttachment(wpId, filePath);
            return;
        }
        vscode.window.showErrorMessage('Cannot upload files while offline.');
    }
    
    async fetchImageAsBase64(url: string): Promise<string> {
        if (!this.network.isOnline) {
             throw new Error("Offline");
        }
        return this.client.fetchImageAsBase64(url);
    }


    async addComment(wpId: number, comment: string): Promise<void> {
        if (this.network.isOnline) {
            try {
                await this.client.addComment(wpId, comment);
                return;
            } catch (e) {
                console.error('Add comment failed online', e);
                // Proceed to queue
            }
        }

        await this.queueAction({
            id: this.generateId(),
            type: 'add_comment',
            timestamp: Date.now(),
            targetId: wpId,
            payload: { comment },
            retryCount: 0
        });
        
        vscode.window.showInformationMessage('You are offline. Comment queued.');
    }

    private async queueAction(action: PendingAction): Promise<void> {
        await this.storage.startPendingAction(action);
    }

    private generateId(): string {
        return Math.random().toString(36).substring(2, 15);
    }

    private async syncPendingActions() {
        const actions = this.storage.getPendingActions();
        if (actions.length === 0) return;

        vscode.window.setStatusBarMessage('$(sync~spin) Syncing OpenProject...', 3000);

        for (const action of actions) {
            try {
                if (action.type === 'add_comment' && action.targetId) {
                    await this.client.addComment(action.targetId, action.payload.comment);
                } else if (action.type === 'change_status' && action.targetId) {
                    // Try to get fresh lockVersion or use stored one?
                    // Strategy: Fetch fresh WP to get lockVersion actions.
                    try {
                        const wp = await this.client.getWorkPackage(action.targetId);
                        await this.client.updateWorkPackage(action.targetId, {
                            lockVersion: wp.lockVersion,
                            _links: { status: { href: `/api/v3/statuses/${action.payload.statusId}` } }
                        });
                    } catch (e) {
                        console.warn('Failed to sync status change, likely conflict or deleted WP', e);
                    }
                }
                
                await this.storage.removePendingAction(action.id);
            } catch (e) {
                console.error('Failed to sync action', action, e);
            }
        }
        vscode.window.setStatusBarMessage('$(check) OpenProject Synced', 3000);
    }
}
