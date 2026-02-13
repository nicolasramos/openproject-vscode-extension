import * as vscode from 'vscode';
import { OpenProjectClient } from '../api/client';

export class NetworkManager {
    private _isOnline: boolean = true;
    private _onStatusChange = new vscode.EventEmitter<boolean>();
    public readonly onStatusChange = this._onStatusChange.event;
    private checkInterval: NodeJS.Timeout | undefined;

    constructor(private client: OpenProjectClient) {
        this.startMonitoring();
    }

    get isOnline(): boolean {
        return this._isOnline;
    }

    private startMonitoring() {
        // Initial check async
        this.check();
        // Periodic check every 30s
        this.checkInterval = setInterval(() => this.check(), 30000);
    }

    async check() {
        const online = await this.client.checkConnection();
        if (this._isOnline !== online) {
            this._isOnline = online;
            this._onStatusChange.fire(online);
            if (!online) {
                vscode.window.setStatusBarMessage('$(cloud-offline) OpenProject Offline', 5000);
            } else {
                vscode.window.setStatusBarMessage('$(cloud-upload) OpenProject Online', 5000);
            }
        }
    }

    dispose() {
        if (this.checkInterval) {
            clearInterval(this.checkInterval);
        }
        this._onStatusChange.dispose();
    }
}
