import { Client, GatewayIntentBits, REST, Routes, Interaction } from 'discord.js';
import * as dotenv from 'dotenv';
import * as monitorCmd from './commands/monitor';
import * as forceCheckCmd from './commands/force-check';
import * as clearJobsCmd from './commands/clear-jobs';
import * as monitorsCmd from './commands/monitors';
import { handleMonitorsUI } from './interactions/monitorsUI';

dotenv.config();

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;

if (!DISCORD_TOKEN) {
    console.error("DISCORD_TOKEN is missing in environment variables!");
    process.exit(1);
}

const commands = [
    monitorCmd,
    forceCheckCmd,
    clearJobsCmd,
    monitorsCmd
];

const slashCommands = commands.map(c => c.data.toJSON());

const client = new Client({ intents: [GatewayIntentBits.Guilds] });
const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);

client.once('ready', async () => {
    console.log(`Bot logged in as ${client.user?.tag}`);

    try {
        console.log('Started refreshing application (/) commands.');
        await rest.put(
            Routes.applicationCommands(client.user?.id || ''),
            { body: slashCommands },
        );
        console.log('Successfully reloaded application (/) commands.');
    } catch (error) {
        console.error(error);
    }
});

client.on('interactionCreate', async (interaction: Interaction) => {
    try {
        if (interaction.isChatInputCommand()) {
            const command = commands.find(c => c.data.name === interaction.commandName);
            if (command) {
                // Ignore TS type mismatch here if discord.js versions have subtle interaction typing discrepancies 
                // Because we are positive it's a ChatInputCommandInteraction by the check above.
                await command.execute(interaction as any);
            }
        } else {
            // Handle UI interactions (buttons, modals, select menus)
            await handleMonitorsUI(interaction);
        }
    } catch (error) {
        console.error('Error handling interaction', error);
        if (interaction.isRepliable() && !interaction.replied) {
            await interaction.reply({ content: 'An unexpected error occurred.', ephemeral: true }).catch(console.error);
        }
    }
});

client.login(DISCORD_TOKEN);

