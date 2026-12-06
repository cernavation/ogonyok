import { after } from 'next/server'

export function runAfterResponse(task: () => Promise<void>): void {
  const safeTask = async () => {
    try {
      await task()
    } catch {
      // Фоновые задачи не должны прерывать основной ответ
    }
  }
  try {
    after(safeTask)
  } catch {
    void safeTask()
  }
}
