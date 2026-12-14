# Angular AI Kit components in Chat IA

Source: https://github.com/hassantayyab/angular-ai-kit/tree/e3b158f1df8ee6b084db3ba10e15c1cc45391fe1 (MIT, Hassan Tayyab).
Ports preserve the chat API and accessibility conventions of the CRM without requiring Angular 21, Spartan, or a global theme change.

- ChatContainer, ConversationList, MessageList: chat shell, shared searchable history, and message log.
- UserMessage, MessageActions, PromptSuggestions, ChatInput, AttachmentCard, IconButton, AutoResizeDirective: message and composition controls.
- AiResponse, MarkdownRenderer, CodeBlock, ResponseActions, FeedbackButtons, StreamingText, TypingIndicator: responses, rendering and execution status.
- StreamingText displays real server-sent progress updates; the current API does not send answer tokens.
- Feedback is local to the rendered message. Retry/edit prepares a draft only; it never runs tools or edits history. TXT/MD attachment inserts local text only on explicit action. Sending still requires the existing user action and approval rules.
