import type { INodeProperties } from 'n8n-workflow';

import { PLATFORMS } from '../shared/build';

const show = (resource: string, operation: string[]) => ({
	show: { resource: [resource], operation },
});

const WHEN_OPTIONS = [
	{
		name: 'At Golden Hour',
		value: 'goldenHour',
		description: "Each platform's next golden hour, in your audience's time zone",
	},
	{
		name: 'At a Time',
		value: 'time',
		description: 'The date and time you pick, on every platform',
	},
	{
		name: 'Next Queue Time',
		value: 'queue',
		description: 'Your next free posting time from Octoque',
	},
	{ name: 'Now', value: 'now', description: 'Post straight away' },
];

export const properties: INodeProperties[] = [
	{
		displayName: 'Resource',
		name: 'resource',
		type: 'options',
		noDataExpression: true,
		options: [
			{ name: 'Account', value: 'account' },
			{ name: 'Analytic', value: 'analytics' },
			{ name: 'Best Time', value: 'goldenHour' },
			{ name: 'Media', value: 'media' },
			{ name: 'Post', value: 'post' },
		],
		default: 'post',
	},

	// --- operations ---------------------------------------------------------------------------------------------
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['account'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List the connected accounts you can post to',
				action: 'Get many accounts',
			},
		],
		default: 'getAll',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['post'] } },
		options: [
			{
				name: 'Cancel',
				value: 'cancel',
				description: 'Unschedule a post: what was waiting to go out becomes a draft again',
				action: 'Cancel a post',
			},
			{
				name: 'Create',
				value: 'create',
				description:
					'Create a post and schedule it at golden hour, at a time, in the queue or now, or keep it as a draft',
				action: 'Create a post',
			},
			{
				name: 'Delete',
				value: 'delete',
				description: 'Delete a post that has not gone out',
				action: 'Delete a post',
			},
			{
				name: 'Get',
				value: 'get',
				description: "Get a post with each platform's status and link",
				action: 'Get a post',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List posts, newest first',
				action: 'Get many posts',
			},
			{
				name: 'Retry',
				value: 'retry',
				description: "Try the platforms that didn't post again",
				action: 'Retry a post',
			},
			{
				name: 'Send',
				value: 'send',
				description: 'Schedule or post a draft',
				action: 'Send a draft post',
			},
		],
		default: 'create',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['media'] } },
		options: [
			{
				name: 'Upload',
				value: 'upload',
				description: 'Upload a video or photo from a file or a link, to use in posts',
				action: 'Upload media',
			},
		],
		default: 'upload',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['goldenHour'] } },
		options: [
			{
				name: 'Get',
				value: 'get',
				description: 'Get the next golden hour per platform, in your audience time zone',
				action: 'Get the best time to post',
			},
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['analytics'] } },
		options: [
			{
				name: 'Get Post Results',
				value: 'getPostMetrics',
				description: 'Views, likes, comments and shares per platform for one post',
				action: 'Get post results',
			},
			{
				name: 'Get Summary',
				value: 'getSummary',
				description: 'Results across your posts for the last days',
				action: 'Get a results summary',
			},
		],
		default: 'getSummary',
	},

	// --- post: create -------------------------------------------------------------------------------------------
	{
		displayName: 'Account Names or IDs',
		name: 'accountIds',
		type: 'multiOptions',
		typeOptions: { loadOptionsMethod: 'getAccounts' },
		required: true,
		default: [],
		displayOptions: show('post', ['create']),
		description:
			'The accounts to post to. Choose from the list, or specify IDs using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	{
		displayName: 'Caption',
		name: 'caption',
		type: 'string',
		typeOptions: { rows: 5 },
		default: '',
		displayOptions: show('post', ['create']),
		description:
			'The caption every platform gets, unless you set a caption for that platform below',
	},
	{
		displayName: 'When',
		name: 'when',
		type: 'options',
		default: 'draft',
		displayOptions: show('post', ['create']),
		options: [
			...WHEN_OPTIONS,
			{ name: 'Save as Draft', value: 'draft', description: 'Keep it in Octoque to finish later' },
		],
	},
	{
		displayName: 'Send',
		name: 'sendWhen',
		type: 'options',
		default: 'goldenHour',
		displayOptions: show('post', ['send']),
		options: WHEN_OPTIONS,
	},
	{
		displayName: 'Date and Time',
		name: 'scheduledAt',
		type: 'dateTime',
		required: true,
		default: '',
		displayOptions: { show: { resource: ['post'], operation: ['create'], when: ['time'] } },
		description: 'A time without a time zone is read as UTC',
	},
	{
		displayName: 'Date and Time',
		name: 'scheduledAt',
		type: 'dateTime',
		required: true,
		default: '',
		displayOptions: { show: { resource: ['post'], operation: ['send'], sendWhen: ['time'] } },
		description: 'A time without a time zone is read as UTC',
	},
	{
		displayName: 'Video or Photo',
		name: 'mediaSource',
		type: 'options',
		default: 'none',
		displayOptions: show('post', ['create']),
		options: [
			{ name: 'None (Text Only)', value: 'none' },
			{ name: 'From a File in This Workflow', value: 'binary' },
			{ name: 'From a Link', value: 'url' },
			{ name: 'Already Uploaded (Media IDs)', value: 'ids' },
		],
	},
	{
		displayName: 'Input Binary Fields',
		name: 'binaryProperties',
		type: 'string',
		default: 'data',
		displayOptions: {
			show: { resource: ['post'], operation: ['create'], mediaSource: ['binary'] },
		},
		hint: 'The binary field names holding the files, separated by commas, in the order to post them',
	},
	{
		displayName: 'Media URLs',
		name: 'mediaUrls',
		type: 'string',
		default: '',
		placeholder: 'https://example.com/video.mp4',
		displayOptions: { show: { resource: ['post'], operation: ['create'], mediaSource: ['url'] } },
		description: 'One or more https links to MP4, MOV, JPG, PNG or WebP files, separated by commas',
	},
	{
		displayName: 'Media IDs',
		name: 'mediaIds',
		type: 'string',
		default: '',
		displayOptions: { show: { resource: ['post'], operation: ['create'], mediaSource: ['ids'] } },
		description: 'IDs from Media, then Upload, separated by commas',
	},
	{
		displayName: 'Per-Platform Captions',
		name: 'platformCaptions',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		placeholder: 'Add Platform Caption',
		displayOptions: show('post', ['create']),
		options: [
			{
				displayName: 'Caption',
				name: 'caption',
				values: [
					{
						displayName: 'Platform',
						name: 'platform',
						type: 'options',
						options: PLATFORMS,
						default: 'instagram',
					},
					{
						displayName: 'Caption',
						name: 'caption',
						type: 'string',
						typeOptions: { rows: 4 },
						default: '',
						description:
							'Used for every chosen account on this platform instead of the main caption',
					},
				],
			},
		],
	},
	{
		displayName: 'Platform Options',
		name: 'accountOptions',
		type: 'fixedCollection',
		typeOptions: { multipleValues: true },
		default: {},
		placeholder: 'Add Platform Options',
		displayOptions: show('post', ['create']),
		description:
			"Each platform's own choices for one account, such as a Pinterest board, a Reddit community or a YouTube title. Keys are in the API reference.",
		options: [
			{
				displayName: 'Option',
				name: 'option',
				values: [
					{
						displayName: 'Account Name or ID',
						name: 'accountId',
						type: 'options',
						typeOptions: { loadOptionsMethod: 'getAccounts' },
						default: '',
						description:
							'Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>',
					},
					{ displayName: 'Options (JSON)', name: 'options', type: 'json', default: '{}' },
				],
			},
		],
	},
	{
		displayName: 'Options',
		name: 'options',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('post', ['create']),
		options: [
			{
				displayName: 'Idempotency Key',
				name: 'idempotencyKey',
				type: 'string',
				default: '',
				description:
					'Any unique text, such as the source item ID. Sending the same key again returns the first post instead of making a second one.',
			},
		],
	},

	// --- post: id -----------------------------------------------------------------------------------------------
	{
		displayName: 'Post ID',
		name: 'postId',
		type: 'string',
		required: true,
		default: '',
		displayOptions: {
			show: {
				resource: ['post', 'analytics'],
				operation: ['get', 'send', 'retry', 'cancel', 'delete', 'getPostMetrics'],
			},
		},
	},

	// --- post: get many -----------------------------------------------------------------------------------------
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 200 },
		default: 50,
		displayOptions: show('post', ['getAll']),
		description: 'Max number of results to return',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('post', ['getAll']),
		options: [
			{
				displayName: 'From',
				name: 'from',
				type: 'dateTime',
				default: '',
				description: 'Only posts with a platform scheduled at or after this time',
			},
			{
				displayName: 'Search',
				name: 'search',
				type: 'string',
				default: '',
				description: 'Words in the caption',
			},
			{
				displayName: 'Status',
				name: 'status',
				type: 'multiOptions',
				default: [],
				options: [
					{ name: 'Cancelled', value: 'cancelled' },
					{ name: "Didn't Post", value: 'failed' },
					{ name: 'Draft', value: 'draft' },
					{ name: 'Live', value: 'published' },
					{ name: 'Partly Live', value: 'partial' },
					{ name: 'Posting', value: 'publishing' },
					{ name: 'Scheduled', value: 'scheduled' },
				],
			},
			{
				displayName: 'To',
				name: 'to',
				type: 'dateTime',
				default: '',
				description: 'Only posts with a platform scheduled at or before this time',
			},
		],
	},

	// --- media: upload ------------------------------------------------------------------------------------------
	{
		displayName: 'Source',
		name: 'uploadSource',
		type: 'options',
		default: 'binary',
		displayOptions: show('media', ['upload']),
		options: [
			{ name: 'From a File in This Workflow', value: 'binary' },
			{ name: 'From a Link', value: 'url' },
		],
	},
	{
		displayName: 'Input Binary Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: {
			show: { resource: ['media'], operation: ['upload'], uploadSource: ['binary'] },
		},
		hint: 'The name of the input binary field containing the file to upload',
	},
	{
		displayName: 'Media URL',
		name: 'mediaUrl',
		type: 'string',
		default: '',
		required: true,
		placeholder: 'https://example.com/video.mp4',
		displayOptions: { show: { resource: ['media'], operation: ['upload'], uploadSource: ['url'] } },
	},

	// --- best time ----------------------------------------------------------------------------------------------
	{
		displayName: 'Platforms',
		name: 'platforms',
		type: 'multiOptions',
		options: PLATFORMS,
		default: ['instagram', 'tiktok', 'youtube', 'linkedin', 'x'],
		displayOptions: show('goldenHour', ['get']),
	},

	// --- analytics ----------------------------------------------------------------------------------------------
	{
		displayName: 'Days',
		name: 'days',
		type: 'number',
		typeOptions: { minValue: 7, maxValue: 90 },
		default: 28,
		displayOptions: show('analytics', ['getSummary']),
		description: 'How many days back to count, from 7 to 90',
	},
];
