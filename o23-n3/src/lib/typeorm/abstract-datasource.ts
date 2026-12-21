import {Config, Undefinable} from '@rainbow-o23/n1';
import {DataSource, DataSourceOptions} from 'typeorm';

export interface TypeOrmDataSource {
	getName(): string;

	shouldKeptOnGlobal(): boolean;

	getDataSource(): DataSource;

	initialize(config: Config, entities: DataSourceOptions['entities']): Promise<DataSource>;

	destroy(config?: Config): Promise<void>;

	destroyOnSchedule(config: Config): void;
}

export abstract class AbstractTypeOrmDataSource<O extends DataSourceOptions> implements TypeOrmDataSource {
	private _initialized = false;
	private _destroyed = false;

	private _dataSource: DataSource;

	private _destroyOnScheduleTimeoutInMS: Undefinable<number> = (void 0);
	private _destroyOnScheduleTimeoutHandle: Undefinable<NodeJS.Timeout> = (void 0);

	// noinspection TypeScriptAbstractClassConstructorCanBeMadeProtected
	public constructor(private readonly _name: string) {
	}

	public getName(): string {
		return this._name;
	}

	public isInitialized(): boolean {
		return this._initialized;
	}

	public getDataSource(): DataSource {
		return this._dataSource;
	}

	/**
	 * default true
	 */
	public shouldKeptOnGlobal(): boolean {
		return true;
	}

	protected abstract createOptions(config: Config): O;

	public async initialize(config: Config, entities: DataSourceOptions['entities']): Promise<DataSource> {
		if (this.isInitialized()) {
			return this._dataSource;
		}

		this._dataSource = new DataSource({...this.createOptions(config), entities});
		this._dataSource = await this._dataSource.initialize();
		this._initialized = true;
		this._destroyed = false;

		this._destroyOnScheduleTimeoutInMS = config.getNumber(`typeorm.${this.getName()}.schedule.destroy.timeout`);
		if (this._destroyOnScheduleTimeoutInMS == null) {
			const useGlobal = config.getBoolean(`typeorm.${this.getName()}.schedule.destroy.timeout.use.global`, true);
			if (useGlobal) {
				this._destroyOnScheduleTimeoutInMS = config.getNumber(`typeorm.datasource.schedule.destroy.timeout`);
			}
		}
		if (this._destroyOnScheduleTimeoutInMS != null) {
			// to millisecond
			this._destroyOnScheduleTimeoutInMS = this._destroyOnScheduleTimeoutInMS * 1000;
		}
		return this._dataSource;
	}

	public async destroy(config?: Config): Promise<void> {
		if (this._destroyed) {
			config?.getLogger().warn(`Datasource[${this.getName()}] was destroyed already, do nothing.`, AbstractTypeOrmDataSource.name);
			return;
		} else {
			if (this._destroyOnScheduleTimeoutHandle != null) {
				clearTimeout(this._destroyOnScheduleTimeoutHandle);
			}
			delete this._destroyOnScheduleTimeoutHandle;

			try {
				await this._dataSource.destroy();
				this._destroyed = true;
				this._initialized = false;
			} catch (e) {
				config?.getLogger().error(`Failed to destroy datasource[${this.getName()}], caused by ${e}.`, AbstractTypeOrmDataSource.name);
				throw e;
			}
		}
	}

	public destroyOnSchedule(config: Config): void {
		const timeout = this._destroyOnScheduleTimeoutInMS;
		if (timeout == null) {
			// no timeout
			config.getLogger().warn(`Datasource[${this.getName()}] has no scheduled destroy timeout set, do nothing.`, AbstractTypeOrmDataSource.name);
		} else if (this._destroyed) {
			config.getLogger().warn(`Datasource[${this.getName()}] was destroyed already, do nothing.`, AbstractTypeOrmDataSource.name);
		} else if (this._destroyOnScheduleTimeoutHandle != null) {
			config.getLogger().log(`Scheduled destroy datasource[${this.getName()}] already planned.`, AbstractTypeOrmDataSource.name);
		} else {
			config.getLogger().log(`Scheduled destroy datasource[${this.getName()}] on next ${timeout}ms.`, AbstractTypeOrmDataSource.name);
			this._destroyOnScheduleTimeoutHandle = setTimeout(async () => {
				try {
					await this.destroy(config);
				} catch {
					// do nothing, already logged.
				}
			}, timeout);
			this._destroyOnScheduleTimeoutHandle?.unref();
		}
	}
}
