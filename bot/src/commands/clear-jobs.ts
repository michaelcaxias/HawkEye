import { SlashCommandBuilder, ChatInputCommandInteraction } from 'discord.js';
import { monitorQueue, connection } from '../queue';

export const data = new SlashCommandBuilder()
    .setName('clear-jobs')
    .setDescription('Clear all current monitoring schedules and queues');

export async function execute(interaction: ChatInputCommandInteraction) {
    try {
        await monitorQueue.pause();
        await monitorQueue.drain();
        const repeatableJobs = await monitorQueue.getRepeatableJobs();
        for (const job of repeatableJobs) {
            await monitorQueue.removeRepeatableByKey(job.key);
        }
        await connection.del('hawkeye:monitors');
        await monitorQueue.resume();
        await interaction.reply({ content: '🧹 Todas as filas e agendamentos foram limpos.', ephemeral: true });
    } catch (e) {
        console.error(e);
        await interaction.reply({ content: 'Erro ao limpar a fila.', ephemeral: true });
    }
}
