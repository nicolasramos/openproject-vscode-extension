import * as vscode from 'vscode';
import { OpenProjectClient } from '../api/client';
import { WorkPackage, Activity } from '../api/types';
import { ActivitiesPanel } from '../views/activitiesPanel';
import { DataService } from './data';

/**
 * State stored in globalState for notification tracking
 */
interface NotificationState {
    lastCheck: string; // ISO 8601 timestamp
    seenActivityIds: string[]; // Activity IDs already notified
}

/**
 * Detected notification event
 */
interface NotificationEvent {
    type: 'comment' | 'status_change';
    workPackage: WorkPackage;
    activity: Activity;
    message: string;
}

/**
 * Service for polling OpenProject and showing notifications
 */
export class NotificationService {
    private static readonly STATE_KEY = 'openproject.notifications.state';
    private static readonly DEFAULT_POLL_INTERVAL = 300; // 5 minutes in seconds
    
    private pollingTimer: NodeJS.Timeout | null = null;
    private stopped = false;
    private context: vscode.ExtensionContext;
    private client: OpenProjectClient;
    private dataService: DataService;
    private workspaceId: string;
    private enabled: boolean;
    private pollInterval: number;

    constructor(
        context: vscode.ExtensionContext,
        client: OpenProjectClient,
        dataService: DataService,
        workspaceId: string,
        enabled: boolean = true,
        pollInterval: number = NotificationService.DEFAULT_POLL_INTERVAL
    ) {
        this.context = context;
        this.client = client;
        this.dataService = dataService;
        this.workspaceId = workspaceId;
        this.enabled = enabled;
        this.pollInterval = pollInterval;
    }

    /**
     * Move the unprefixed notification state onto a workspace.
     * Used once, when the legacy single instance becomes the Default workspace.
     */
    static async adoptLegacyState(context: vscode.ExtensionContext, workspaceId: string): Promise<void> {
        const legacy = context.globalState.get<NotificationState>(NotificationService.STATE_KEY);
        if (legacy === undefined) {
            return;
        }
        await context.globalState.update(NotificationService.stateKeyFor(workspaceId), legacy);
        await context.globalState.update(NotificationService.STATE_KEY, undefined);
    }

    private static stateKeyFor(workspaceId: string): string {
        return `${NotificationService.STATE_KEY}.${workspaceId}`;
    }

    private stateKey(): string {
        return NotificationService.stateKeyFor(this.workspaceId);
    }

    /**
     * Start polling for notifications
     */
    startPolling(): void {
        if (!this.enabled) {
            console.log('Notifications disabled, not starting polling');
            return;
        }

        // Stop any existing timer without marking this new session as stopped.
        this.stopTimer();
        this.stopped = false;

        console.log(`Starting notification polling every ${this.pollInterval} seconds`);

        // Poll immediately
        this.checkForUpdates().catch(err => {
            console.error('Error in initial notification check:', err);
        });

        // Then poll at interval
        this.pollingTimer = setInterval(() => {
            this.checkForUpdates().catch(err => {
                console.error('Error in notification polling:', err);
            });
        }, this.pollInterval * 1000);
    }

    /**
     * Stop polling
     */
    stopPolling(): void {
        this.stopped = true;
        this.stopTimer();
    }

    private stopTimer(): void {
        if (this.pollingTimer) {
            clearInterval(this.pollingTimer);
            this.pollingTimer = null;
            console.log('Stopped notification polling');
        }
    }

    /**
     * Main polling function - check for new activities
     */
    private async checkForUpdates(): Promise<void> {
        if (this.stopped) {
            return;
        }

        try {
            // Get current state
            const state = this.getState();
            const lastCheckDate = state.lastCheck ? new Date(state.lastCheck) : new Date(0);

            // Notification query is independent of the tree: no status filter,
            // no updatedAt sort, and no Load more offset. Do not switch this to
            // queryWorkPackages; that would change which packages are polled.
            const workPackages = await this.client.getNotificationWorkPackages();
            
            const newEvents: NotificationEvent[] = [];

            // Check each work package for new activities
            for (const wp of workPackages) {
                if (this.stopped) {
                    return;
                }
                try {
                    const activities = await this.client.getWorkPackageActivities(wp.id);
                    
                    // Filter to new activities since last check
                    const newActivities = activities.filter((activity: Activity) => {
                        const activityDate = new Date(activity.createdAt);
                        const isNew = activityDate > lastCheckDate;
                        const notSeen = !state.seenActivityIds.includes(activity.id.toString());
                        return isNew && notSeen;
                    });

                    // Detect notification-worthy events
                    for (const activity of newActivities) {
                        const event = this.detectEvent(wp, activity);
                        if (event) {
                            newEvents.push(event);
                        }
                    }
                } catch (err) {
                    console.error(`Error fetching activities for WP ${wp.id}:`, err);
                }
            }

            // Show notifications. A workspace switch sets stopped so this
            // in-flight poll cannot open a panel for the previous instance.
            for (const event of newEvents) {
                if (this.stopped) {
                    return;
                }
                await this.showNotification(event);
            }

            if (this.stopped) {
                return;
            }

            // Update state
            this.updateState(newEvents);

        } catch (err) {
            console.error('Error checking for notifications:', err);
        }
    }

    /**
     * Detect if an activity should trigger a notification
     */
    private detectEvent(workPackage: WorkPackage, activity: Activity): NotificationEvent | null {
        // Check for comment
        if (activity.comment && activity.comment.html && activity.comment.html.trim()) {
            const userLink = activity._links?.user;
            const userName = (userLink && !Array.isArray(userLink) && userLink.title) 
                ? userLink.title 
                : 'Someone';
            return {
                type: 'comment',
                workPackage,
                activity,
                message: `${userName} commented on #${workPackage.id}: ${workPackage.subject}`
            };
        }

        // Check for status change
        // In OpenProject API, status changes appear in the activity details
        // We need to check if the activity has any changes at all
        if (activity.details && activity.details.length > 0) {
            const userLink = activity._links?.user;
            const userName = (userLink && !Array.isArray(userLink) && userLink.title) 
                ? userLink.title 
                : 'Someone';
            return {
                type: 'status_change',
                workPackage,
                activity,
                message: `${userName} changed status of #${workPackage.id}: ${workPackage.subject}`
            };
        }

        return null;
    }

    /**
     * Send a test notification to verify UI
     */
    async sendTestNotification(): Promise<void> {
        const dummyWorkPackage: WorkPackage = {
            _type: 'WorkPackage',
            id: 123,
            lockVersion: 1,
            subject: 'Test Notification Task',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
            _links: { 
                self: { href: '/api/v3/work_packages/123' },
                priority: { href: '#', title: 'Normal' },
                status: { href: '#', title: 'New' },
                type: { href: '#', title: 'Task' }
            }
        };

        const dummyActivity: Activity = {
            _type: 'Activity',
            id: 999,
            createdAt: new Date().toISOString(),
            comment: { format: 'plain', raw: 'This is a test comment', html: 'This is a test comment' },
            _links: { self: { href: '#' } }
        };

        const event: NotificationEvent = {
            type: 'comment',
            workPackage: dummyWorkPackage,
            activity: dummyActivity,
            message: 'Test User commented on #123: Test Notification Task'
        };

        await this.showNotification(event);
    }

    /**
     * Show notification to user
     */
    private async showNotification(event: NotificationEvent): Promise<void> {
        const icon = event.type === 'comment' ? '💬' : '🔄';
        const action = await vscode.window.showInformationMessage(
            `${icon} ${event.message}`,
            'View'
        );

        if (action === 'View') {
            if (this.stopped) {
                return;
            }
            ActivitiesPanel.createOrShow(
                this.context.extensionUri,
                this.dataService,
                event.workPackage.id,
                this.client.getInstanceUrl()
            );
        }
    }

    /**
     * Get current state from globalState
     */
    private getState(): NotificationState {
        return this.context.globalState.get<NotificationState>(
            this.stateKey(),
            { lastCheck: new Date(0).toISOString(), seenActivityIds: [] }
        );
    }

    /**
     * Update state after processing notifications
     */
    private updateState(events: NotificationEvent[]): void {
        const currentState = this.getState();
        
        const newSeenIds = events.map(e => e.activity.id.toString());
        const updatedSeenIds = [...currentState.seenActivityIds, ...newSeenIds];

        // Keep only last 1000 IDs to prevent unbounded growth
        const trimmedSeenIds = updatedSeenIds.slice(-1000);

        const newState: NotificationState = {
            lastCheck: new Date().toISOString(),
            seenActivityIds: trimmedSeenIds
        };

        this.context.globalState.update(this.stateKey(), newState);
    }

    /**
     * Update settings
     */
    updateSettings(enabled: boolean, pollInterval: number): void {
        const wasEnabled = this.enabled;
        this.enabled = enabled;
        this.pollInterval = pollInterval;

        if (enabled && !wasEnabled) {
            this.startPolling();
        } else if (!enabled && wasEnabled) {
            this.stopPolling();
        } else if (enabled) {
            // Restart with new interval
            this.stopPolling();
            this.startPolling();
        }
    }
}
