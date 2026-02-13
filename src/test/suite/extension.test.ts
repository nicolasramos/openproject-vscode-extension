import * as assert from 'assert';
import * as vscode from 'vscode';

suite('Extension Test Suite', () => {
    vscode.window.showInformationMessage('Start all tests.');

    test('Extension should be present', () => {
        assert.ok(vscode.extensions.getExtension('nicolasramos.openproject-vscode'));
    });

    test('Extension should activate', async () => {
        const extension = vscode.extensions.getExtension('nicolasramos.openproject-vscode');
        assert.ok(extension);
        await extension.activate();
        assert.strictEqual(extension.isActive, true);
    });

    test('Commands should be registered', async () => {
        const commands = await vscode.commands.getCommands(true);
        
        const expectedCommands = [
            'openproject.authenticate',
            'openproject.refresh',
            'openproject.viewActivities',
            'openproject.addComment',
            'openproject.changeStatus',
            'openproject.openInBrowser'
        ];

        expectedCommands.forEach(cmd => {
            assert.ok(
                commands.includes(cmd),
                `Command ${cmd} should be registered`
            );
        });
    });
});
