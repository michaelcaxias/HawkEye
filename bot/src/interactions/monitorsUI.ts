import { Interaction, ActionRowBuilder, ButtonBuilder, ButtonStyle, ModalBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import * as crypto from 'crypto';
import { monitorQueue, connection, syncRepeatableJobs } from '../queue';
import { MonitorJobData } from '../../../shared/types';

export async function handleMonitorsUI(interaction: Interaction) {
    if (interaction.isStringSelectMenu() && interaction.customId === 'select_monitor') {
        const monitorId = interaction.values[0];
        const dataStr = await connection.hget('hawkeye:monitors', monitorId);

        if (!dataStr) {
            await interaction.reply({ content: 'Monitor não encontrado. Talvez já tenha sido deletado.', ephemeral: true });
            return;
        }

        const data = JSON.parse(dataStr);

        const btnForce = new ButtonBuilder()
            .setCustomId(`force_${monitorId}`)
            .setLabel('Print Forçado')
            .setStyle(ButtonStyle.Primary);

        const btnEdit = new ButtonBuilder()
            .setCustomId(`edit_${monitorId}`)
            .setLabel('Alterar Link')
            .setStyle(ButtonStyle.Secondary);

        const btnDelete = new ButtonBuilder()
            .setCustomId(`delete_${monitorId}`)
            .setLabel('Deletar Monitor')
            .setStyle(ButtonStyle.Danger);

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(btnForce, btnEdit, btnDelete);

        await interaction.update({
            content: `**Monitor Selecionado:**\n**URL:** ${data.url}\n**Seletor:** \`${data.selector}\`\n\nO que deseja fazer?`,
            components: [row]
        });
        return;
    }

    if (interaction.isButton()) {
        const [action, ...idParts] = interaction.customId.split('_');
        const id = idParts.join('_');

        if (action === 'force') {
            const dataStr = await connection.hget('hawkeye:monitors', id);
            if (!dataStr) return interaction.reply({ content: 'Monitor não encontrado!', ephemeral: true });

            const data = JSON.parse(dataStr);
            console.log(`[Bot] Forcing check via button: ${data.url}`);
            await monitorQueue.add('force-check-website', { ...data, force: true });
            await interaction.reply({ content: '🚀 Verificação forçada encaminhada para a fila!', ephemeral: true });
        } else if (action === 'delete') {
            await connection.hdel('hawkeye:monitors', id);
            await syncRepeatableJobs();
            await interaction.reply({ content: '🗑️ Monitor deletado com sucesso!', ephemeral: true });
        } else if (action === 'edit') {
            const dataStr = await connection.hget('hawkeye:monitors', id);
            if (!dataStr) return interaction.reply({ content: 'Monitor não encontrado!', ephemeral: true });
            const data = JSON.parse(dataStr);

            const modal = new ModalBuilder()
                .setCustomId(`modal_edit_${id}`)
                .setTitle('Editar Monitor');

            const urlInput = new TextInputBuilder()
                .setCustomId('urlInput')
                .setLabel('Nova URL')
                .setStyle(TextInputStyle.Short)
                .setValue(data.url)
                .setRequired(true);

            const selectorInput = new TextInputBuilder()
                .setCustomId('selectorInput')
                .setLabel('Novo Seletor')
                .setStyle(TextInputStyle.Short)
                .setValue(data.selector)
                .setRequired(true);

            modal.addComponents(
                new ActionRowBuilder<TextInputBuilder>().addComponents(urlInput),
                new ActionRowBuilder<TextInputBuilder>().addComponents(selectorInput)
            );

            await interaction.showModal(modal);
        }
        return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith('modal_edit_')) {
        const id = interaction.customId.replace('modal_edit_', '');
        const newUrl = interaction.fields.getTextInputValue('urlInput');
        const newSelector = interaction.fields.getTextInputValue('selectorInput');

        const oldDataStr = await connection.hget('hawkeye:monitors', id);
        if (oldDataStr) {
            const oldData = JSON.parse(oldDataStr);
            const newData: MonitorJobData = { url: newUrl, selector: newSelector, webhookUrl: oldData.webhookUrl };
            const newId = crypto.createHash('md5').update(newUrl + newSelector + oldData.webhookUrl).digest('hex');

            await connection.hdel('hawkeye:monitors', id); // Remove old
            await connection.hset('hawkeye:monitors', newId, JSON.stringify(newData)); // Set new
            await syncRepeatableJobs();

            await interaction.reply({ content: `✅ Monitor atualizado com sucesso!\n**Nova URL:** ${newUrl}\n**Novo Seletor:** \`${newSelector}\``, ephemeral: true });
        } else {
            await interaction.reply({ content: 'O monitor original não foi encontrado para edição.', ephemeral: true });
        }
        return;
    }
}
