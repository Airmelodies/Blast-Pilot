
import { GoogleGenAI, Type } from "@google/genai";
import { ProjectMemory, ChatMessage } from "../types";
import { SYSTEM_PROMPT_TEMPLATE } from "../constants";

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

export async function askPilot(
  prompt: string | any[], 
  memory: ProjectMemory, 
  history: ChatMessage[]
) {
  const systemInstruction = `
    ${SYSTEM_PROMPT_TEMPLATE}
    
    Current Project Memory:
    DISCOVERY: ${memory.discovery}
    TASK PLAN: ${memory.task_plan}
    FINDINGS: ${memory.findings}
    PROGRESS: ${memory.progress}
    CONSTITUTION: ${memory.gemini}
  `;

  const contents = history
    .filter(msg => msg.role !== 'system')
    .map(msg => ({ 
      role: msg.role === 'model' ? 'model' : 'user', 
      parts: msg.parts || [{ text: msg.content }] 
    }));

  if (Array.isArray(prompt)) {
    contents.push({ role: 'user', parts: prompt });
  } else {
    contents.push({ role: 'user', parts: [{ text: prompt }] });
  }

  const response = await ai.models.generateContent({
    model: 'gemini-3-pro-preview',
    contents: contents,
    config: {
      systemInstruction: systemInstruction,
      temperature: 0.7,
      topK: 40,
      topP: 0.95,
      thinkingConfig: { thinkingBudget: 4000 }
    }
  });

  return response.text || "I'm having trouble processing that request.";
}

export async function updateMemoryFiles(prompt: string, currentMemory: ProjectMemory): Promise<ProjectMemory> {
  const response = await ai.models.generateContent({
    model: 'gemini-3-flash-preview',
    contents: `Based on this update: "${prompt}", update the five memory files (Discovery, Task Plan, Findings, Progress, Gemini Constitution). Return as valid JSON with keys: discovery, task_plan, findings, progress, gemini. Current contents: ${JSON.stringify(currentMemory)}`,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          discovery: { type: Type.STRING },
          task_plan: { type: Type.STRING },
          findings: { type: Type.STRING },
          progress: { type: Type.STRING },
          gemini: { type: Type.STRING },
        },
        required: ['discovery', 'task_plan', 'findings', 'progress', 'gemini']
      }
    }
  });

  try {
    const text = response.text || "{}";
    return JSON.parse(text) as ProjectMemory;
  } catch (e) {
    console.error("Failed to parse memory update", e);
    return currentMemory;
  }
}
