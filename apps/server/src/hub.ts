import type { HistoryEntry, RenderJob, TimelineProject } from "@studio/schema";

export interface WebSocketLike {
  readyState: number;
  send(data: string): void;
  on(event: "message", listener: (data: unknown) => void): void;
  on(event: "close", listener: () => void): void;
}

interface ClientRecord {
  socket: WebSocketLike;
  projectId: string | null;
}

export class RealtimeHub {
  private readonly clients = new Set<ClientRecord>();
  private readonly pingInterval: NodeJS.Timeout;

  constructor() {
    // 25s heartbeat keeps connections alive through Cloudflare Tunnel (100s idle timeout)
    this.pingInterval = setInterval(() => {
      for (const client of this.clients) {
        if (client.socket.readyState === 1) {
          try {
            client.socket.send(JSON.stringify({ type: "ping", ts: Date.now() }));
          } catch {
            // ignore broken pipe
          }
        }
      }
    }, 25_000);
    this.pingInterval.unref();
  }

  register(socket: WebSocketLike, projectId: string | null) {
    const record: ClientRecord = { socket, projectId };
    this.clients.add(record);

    socket.on("message", (raw: unknown) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string; projectId?: string };
        if (msg.type === "subscribe" && typeof msg.projectId === "string") {
          record.projectId = msg.projectId;
        }
      } catch {
        // ignore invalid frames
      }
    });

    socket.on("close", () => {
      this.clients.delete(record);
    });
  }

  broadcastProject(project: TimelineProject, historyEntry?: HistoryEntry) {
    this.sendToProject(project.id, {
      type: "project.updated",
      project,
      historyEntry,
    });
  }

  broadcastRenderJob(job: RenderJob) {
    this.sendToProject(job.projectId, {
      type: "render.updated",
      job,
    });
  }

  broadcastComment(projectId: string, comment: unknown) {
    this.sendToProject(projectId, {
      type: "comment.added",
      projectId,
      comment,
    });
  }

  broadcastHandoff(projectId: string, tasks: unknown[]) {
    this.sendToProject(projectId, {
      type: "handoff.updated",
      projectId,
      tasks,
    });
  }

  private sendToProject(projectId: string, payload: unknown) {
    const text = JSON.stringify(payload);
    for (const client of this.clients) {
      if (
        client.socket.readyState === 1 &&
        (client.projectId === null || client.projectId === projectId)
      ) {
        try {
          client.socket.send(text);
        } catch {
          // ignore
        }
      }
    }
  }

  close() {
    clearInterval(this.pingInterval);
  }
}
