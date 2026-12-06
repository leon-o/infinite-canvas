import { contribute, definePlugin } from "@infinite-canvas/plugin-sdk";
import { agentTools, commands, settings } from "@infinite-canvas/plugin-sdk/builtin";
import { comfySettings } from "./settings/comfyui";
import {
    findNodeTypes,
    findNodeTypesCommand,
    findNodeTypesTool,
    getWorkflow,
    getWorkflowCommand,
    getWorkflowTool,
    listCommand,
    listTool,
    listWorkflows,
    patchWorkflowCommandImpl,
    patchWorkflowCommand,
    patchWorkflowTool,
    saveWorkflow,
    saveWorkflowCommand,
    saveWorkflowTool,
    setInputRoles,
    setInputRolesCommand,
    setInputRolesTool,
} from "./commands/workflows";
import { setup } from "./setup";
import { comfyImageModelEditor, comfyVideoModelEditor } from "./model/editor";
import { comfyImageScript, comfyVideoScript } from "./model/contribute";
import { comfyChannelType } from "./model/channel";

export default definePlugin({
    setup,
    contributions: [
        contribute(settings, { id: comfySettings.id, value: comfySettings }),
        comfyChannelType,
        comfyImageModelEditor,
        comfyVideoModelEditor,
        comfyImageScript,
        comfyVideoScript,
        contribute(commands, { id: listWorkflows.id, value: listCommand }),
        contribute(commands, { id: getWorkflow.id, value: getWorkflowCommand }),
        contribute(commands, { id: saveWorkflow.id, value: saveWorkflowCommand }),
        contribute(commands, { id: patchWorkflowCommand.id, value: patchWorkflowCommandImpl }),
        contribute(commands, { id: setInputRoles.id, value: setInputRolesCommand }),
        contribute(commands, { id: findNodeTypes.id, value: findNodeTypesCommand }),
        contribute(agentTools, { id: listWorkflows.id, value: listTool }),
        contribute(agentTools, { id: getWorkflow.id, value: getWorkflowTool }),
        contribute(agentTools, { id: saveWorkflow.id, value: saveWorkflowTool }),
        contribute(agentTools, { id: patchWorkflowCommand.id, value: patchWorkflowTool }),
        contribute(agentTools, { id: setInputRoles.id, value: setInputRolesTool }),
        contribute(agentTools, { id: findNodeTypes.id, value: findNodeTypesTool }),
    ],
});
