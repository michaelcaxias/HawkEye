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
            .setStyle(ButtonStyle.Success);

        const btnEditInterval = new ButtonBuilder()
            .setCustomId(`interval_${monitorId}`)
            .setLabel('Alterar Tempo')
            .setStyle(ButtonStyle.Primary);

        const btnEdit = new ButtonBuilder()
            .setCustomId(`edit_${monitorId}`)
            .setLabel('Alterar Link/Seletor')
            .setStyle(ButtonStyle.Secondary);

        const btnDelete = new ButtonBuilder()
            .setCustomId(`delete_${monitorId}`)
            .setLabel('Deletar Monitor')
            .setStyle(ButtonStyle.Danger);

        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(btnForce, btnEditInterval, btnEdit, btnDelete);

        await interaction.update({
            content: `**Monitor Selecionado:**\n**URL:** ${data.url}\n**Seletor:** \`${data.selector}\`\n**Intervalo:** ${data.interval || 10} min\n\nO que deseja fazer?`,
            components: [row]
        });
        return;
    }

    if (interaction.isButton()) {
        const [action, ...idParts] = interaction.customId.split('_');
        const id = idParts.join('_');

        if (action === 'config') {
            if (id === 'clear') {
                await monitorQueue.pause();
                await monitorQueue.drain();
                const repeatableJobs = await monitorQueue.getRepeatableJobs();
                for (const job of repeatableJobs) {
                    await monitorQueue.removeRepeatableByKey(job.key);
                }
                await connection.del('hawkeye:monitors');
                await monitorQueue.resume();
                await interaction.reply({ content: '🧹 **Todos os monitores foram apagados!**', ephemeral: true });
            }

            if (id === 'webhook') {
                const modal = new ModalBuilder()
                    .setCustomId('modal_config_webhook')
                    .setTitle('Configurar Webhook Global');

                const webhookInput = new TextInputBuilder()
                    .setCustomId('webhookInput')
                    .setLabel('URL do Webhook do Discord')
                    .setStyle(TextInputStyle.Short)
                    .setRequired(true);

                modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(webhookInput));
                await interaction.showModal(modal);
            }
            return;
        }

        if (action === 'delete') {
            await connection.hdel('hawkeye:monitors', id);
            await syncRepeatableJobs();
            await interaction.reply({ content: '🗑️ Monitor deletado com sucesso!', ephemeral: true });
        } else if (action === 'force') {
            const dataStr = await connection.hget('hawkeye:monitors', id);
            if (!dataStr) return interaction.reply({ content: 'Monitor não encontrado!', ephemeral: true });

            const data = JSON.parse(dataStr);
            console.log(`[Bot] Forcing check via button: ${data.url}`);
            await monitorQueue.add('force-check-website', { ...data, force: true });
            await interaction.reply({ content: '🚀 Verificação forçada encaminhada para a fila!', ephemeral: true });
        } else if (action === 'interval') {
            const dataStr = await connection.hget('hawkeye:monitors', id);
            if (!dataStr) return interaction.reply({ content: 'Monitor não encontrado!', ephemeral: true });
            const data = JSON.parse(dataStr);

            const modal = new ModalBuilder()
                .setCustomId(`modal_interval_${id}`)
                .setTitle('Alterar Tempo do Monitor');

            const intervalInput = new TextInputBuilder()
                .setCustomId('intervalInput')
                .setLabel('Minutos (Mínimo: 10)')
                .setStyle(TextInputStyle.Short)
                .setValue((data.interval || 10).toString())
                .setRequired(true);

            modal.addComponents(new ActionRowBuilder<TextInputBuilder>().addComponents(intervalInput));
            await interaction.showModal(modal);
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

    if (interaction.isModalSubmit()) {
        if (interaction.customId === 'modal_config_webhook') {
            const newWebhook = interaction.fields.getTextInputValue('webhookInput');
            await connection.set('hawkeye:config:webhookUrl', newWebhook);
            await interaction.reply({ content: `✅ **Webhook atualizado com sucesso!**\nTodos os novos alertas serão enviados para este canal local.`, ephemeral: true });
            return;
        }

        if (interaction.customId.startsWith('modal_interval_')) {
            const id = interaction.customId.replace('modal_interval_', '');
            const rawInterval = interaction.fields.getTextInputValue('intervalInput');
            let parsedInterval = parseInt(rawInterval, 10);

            if (isNaN(parsedInterval) || parsedInterval < 10) {
                parsedInterval = 10;
            }

            const oldDataStr = await connection.hget('hawkeye:monitors', id);
            if (oldDataStr) {
                const oldData = JSON.parse(oldDataStr);
                const newData: MonitorJobData = { ...oldData, interval: parsedInterval };

                await connection.hset('hawkeye:monitors', id, JSON.stringify(newData));
                await syncRepeatableJobs();

                await interaction.reply({ content: `⏳ Intervalo atualizado para **${parsedInterval} minutos**!`, ephemeral: true });
            } else {
                await interaction.reply({ content: 'Monitor não encontrado!', ephemeral: true });
            }
            return;
        }

        if (interaction.customId.startsWith('modal_edit_')) {
            const id = interaction.customId.replace('modal_edit_', '');
            const newUrl = interaction.fields.getTextInputValue('urlInput');
            const newSelector = interaction.fields.getTextInputValue('selectorInput');

            const oldDataStr = await connection.hget('hawkeye:monitors', id);
            if (oldDataStr) {
                const oldData = JSON.parse(oldDataStr);
                const newData: MonitorJobData = { url: newUrl, selector: newSelector, interval: oldData.interval || 10 };
                const newId = crypto.createHash('md5').update(newUrl + newSelector).digest('hex');

                await connection.hdel('hawkeye:monitors', id); // Remove old
                await connection.hset('hawkeye:monitors', newId, JSON.stringify(newData)); // Set new
                await syncRepeatableJobs();

                await interaction.reply({ content: `✅ Monitor atualizado com sucesso!\n**Nova URL:** ${newUrl}\n**Novo Seletor:** \`${newSelector}\``, ephemeral: true });
            } else {
                await interaction.reply({ content: 'O monitor original não foi encontrado para edição.', ephemeral: true });
            }
        }
        return;
    }
}
