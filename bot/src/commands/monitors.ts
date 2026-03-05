import { SlashCommandBuilder, ChatInputCommandInteraction, StringSelectMenuBuilder, ActionRowBuilder } from 'discord.js';
import { connection } from '../queue';

export const data = new SlashCommandBuilder()
    .setName('monitors')
    .setDescription('List and manage active monitors');

export async function execute(interaction: ChatInputCommandInteraction) {
    const monitors = await connection.hgetall('hawkeye:monitors');
    const keys = Object.keys(monitors);

    if (keys.length === 0) {
        await interaction.reply({ content: 'Nenhum monitor ativo no momento.', ephemeral: true });
        return;
    }

    const options = keys.slice(0, 25).map(id => {
        const data = JSON.parse(monitors[id]);
        return {
            label: data.url.length > 50 ? data.url.substring(0, 47) + '...' : data.url,
            description: `Selector: ${data.selector.substring(0, 50)}`,
            value: id
        };
    });

    const select = new StringSelectMenuBuilder()
        .setCustomId('select_monitor')
        .setPlaceholder('Selecione um monitor para gerenciar')
        .addOptions(options);

    const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select);

    await interaction.reply({
        content: 'Selecione abaixo o monitor que deseja gerenciar:',
        components: [row],
        ephemeral: true
    });
}
