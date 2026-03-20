// Implementación ligera de EventEmitter para React Native (reemplaza el módulo 'events' de Node)
class EventEmitter {
    constructor() {
        this.listeners = {};
    }

    on(event, callback) {
        if (!this.listeners[event]) {
            this.listeners[event] = [];
        }
        this.listeners[event].push(callback);
    }

    off(event, callback) {
        if (!this.listeners[event]) return;
        this.listeners[event] = this.listeners[event].filter(cb => cb !== callback);
    }

    emit(event, ...args) {
        if (!this.listeners[event]) return;
        this.listeners[event].forEach(callback => callback(...args));
    }
}

const eventEmitter = new EventEmitter();

export const EVENTS = {
    SYNC_NEEDED: 'sync_needed',
};

export default eventEmitter;
