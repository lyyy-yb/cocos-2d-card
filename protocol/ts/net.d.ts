import * as $protobuf from "protobufjs";
import Long = require("long");

/** Namespace net. */
export namespace net {

    /**
     * Properties of a ServerListRequest.
     * @deprecated Use net.ServerListRequest.$Properties instead.
     */
    interface IServerListRequest extends net.ServerListRequest.$Properties {
    }

    /** Represents a ServerListRequest. */
    class ServerListRequest {

        /**
         * Constructs a new ServerListRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.ServerListRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new ServerListRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ServerListRequest instance
         */
        static create(properties: net.ServerListRequest.$Shape): net.ServerListRequest & net.ServerListRequest.$Shape;
        static create(properties?: net.ServerListRequest.$Properties): net.ServerListRequest;

        /**
         * Encodes the specified ServerListRequest message. Does not implicitly {@link net.ServerListRequest.verify|verify} messages.
         * @param message ServerListRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.ServerListRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ServerListRequest message, length delimited. Does not implicitly {@link net.ServerListRequest.verify|verify} messages.
         * @param message ServerListRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.ServerListRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ServerListRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.ServerListRequest & net.ServerListRequest.$Shape} ServerListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.ServerListRequest & net.ServerListRequest.$Shape;

        /**
         * Decodes a ServerListRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.ServerListRequest & net.ServerListRequest.$Shape} ServerListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.ServerListRequest & net.ServerListRequest.$Shape;

        /**
         * Verifies a ServerListRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ServerListRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ServerListRequest
         */
        static fromObject(object: { [k: string]: any }): net.ServerListRequest;

        /**
         * Creates a plain object from a ServerListRequest message. Also converts values to other types if specified.
         * @param message ServerListRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.ServerListRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ServerListRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for ServerListRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace ServerListRequest {

        /** Properties of a ServerListRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a ServerListRequest. */
        type $Shape = net.ServerListRequest.$Properties;
    }

    /**
     * Properties of a ServerInfo.
     * @deprecated Use net.ServerInfo.$Properties instead.
     */
    interface IServerInfo extends net.ServerInfo.$Properties {
    }

    /** Represents a ServerInfo. */
    class ServerInfo {

        /**
         * Constructs a new ServerInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.ServerInfo.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** ServerInfo id. */
        id: (number|Long);

        /** ServerInfo name. */
        name: string;

        /** ServerInfo status. */
        status: number;

        /** ServerInfo seq. */
        seq: number;

        /**
         * Creates a new ServerInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ServerInfo instance
         */
        static create(properties: net.ServerInfo.$Shape): net.ServerInfo & net.ServerInfo.$Shape;
        static create(properties?: net.ServerInfo.$Properties): net.ServerInfo;

        /**
         * Encodes the specified ServerInfo message. Does not implicitly {@link net.ServerInfo.verify|verify} messages.
         * @param message ServerInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.ServerInfo.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ServerInfo message, length delimited. Does not implicitly {@link net.ServerInfo.verify|verify} messages.
         * @param message ServerInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.ServerInfo.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ServerInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.ServerInfo & net.ServerInfo.$Shape} ServerInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.ServerInfo & net.ServerInfo.$Shape;

        /**
         * Decodes a ServerInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.ServerInfo & net.ServerInfo.$Shape} ServerInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.ServerInfo & net.ServerInfo.$Shape;

        /**
         * Verifies a ServerInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ServerInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ServerInfo
         */
        static fromObject(object: { [k: string]: any }): net.ServerInfo;

        /**
         * Creates a plain object from a ServerInfo message. Also converts values to other types if specified.
         * @param message ServerInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.ServerInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ServerInfo to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for ServerInfo
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace ServerInfo {

        /** Properties of a ServerInfo. */
        interface $Properties {

            /** ServerInfo id */
            id?: (number|Long|null);

            /** ServerInfo name */
            name?: (string|null);

            /** ServerInfo status */
            status?: (number|null);

            /** ServerInfo seq */
            seq?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a ServerInfo. */
        type $Shape = net.ServerInfo.$Properties;
    }

    /**
     * Properties of a ServerListResponse.
     * @deprecated Use net.ServerListResponse.$Properties instead.
     */
    interface IServerListResponse extends net.ServerListResponse.$Properties {
    }

    /** Represents a ServerListResponse. */
    class ServerListResponse {

        /**
         * Constructs a new ServerListResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.ServerListResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** ServerListResponse servers. */
        servers: net.ServerInfo.$Properties[];

        /**
         * Creates a new ServerListResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ServerListResponse instance
         */
        static create(properties: net.ServerListResponse.$Shape): net.ServerListResponse & net.ServerListResponse.$Shape;
        static create(properties?: net.ServerListResponse.$Properties): net.ServerListResponse;

        /**
         * Encodes the specified ServerListResponse message. Does not implicitly {@link net.ServerListResponse.verify|verify} messages.
         * @param message ServerListResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.ServerListResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ServerListResponse message, length delimited. Does not implicitly {@link net.ServerListResponse.verify|verify} messages.
         * @param message ServerListResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.ServerListResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ServerListResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.ServerListResponse & net.ServerListResponse.$Shape} ServerListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.ServerListResponse & net.ServerListResponse.$Shape;

        /**
         * Decodes a ServerListResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.ServerListResponse & net.ServerListResponse.$Shape} ServerListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.ServerListResponse & net.ServerListResponse.$Shape;

        /**
         * Verifies a ServerListResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ServerListResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ServerListResponse
         */
        static fromObject(object: { [k: string]: any }): net.ServerListResponse;

        /**
         * Creates a plain object from a ServerListResponse message. Also converts values to other types if specified.
         * @param message ServerListResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.ServerListResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ServerListResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for ServerListResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace ServerListResponse {

        /** Properties of a ServerListResponse. */
        interface $Properties {

            /** ServerListResponse servers */
            servers?: (net.ServerInfo.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a ServerListResponse. */
        type $Shape = net.ServerListResponse.$Properties;
    }

    /**
     * Properties of a LoginRequest.
     * @deprecated Use net.LoginRequest.$Properties instead.
     */
    interface ILoginRequest extends net.LoginRequest.$Properties {
    }

    /** Represents a LoginRequest. */
    class LoginRequest {

        /**
         * Constructs a new LoginRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.LoginRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** LoginRequest phone. */
        phone: string;

        /** LoginRequest guest. */
        guest: boolean;

        /** LoginRequest serverId. */
        serverId: (number|Long);

        /**
         * Creates a new LoginRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns LoginRequest instance
         */
        static create(properties: net.LoginRequest.$Shape): net.LoginRequest & net.LoginRequest.$Shape;
        static create(properties?: net.LoginRequest.$Properties): net.LoginRequest;

        /**
         * Encodes the specified LoginRequest message. Does not implicitly {@link net.LoginRequest.verify|verify} messages.
         * @param message LoginRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.LoginRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified LoginRequest message, length delimited. Does not implicitly {@link net.LoginRequest.verify|verify} messages.
         * @param message LoginRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.LoginRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a LoginRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.LoginRequest & net.LoginRequest.$Shape} LoginRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.LoginRequest & net.LoginRequest.$Shape;

        /**
         * Decodes a LoginRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.LoginRequest & net.LoginRequest.$Shape} LoginRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.LoginRequest & net.LoginRequest.$Shape;

        /**
         * Verifies a LoginRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a LoginRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns LoginRequest
         */
        static fromObject(object: { [k: string]: any }): net.LoginRequest;

        /**
         * Creates a plain object from a LoginRequest message. Also converts values to other types if specified.
         * @param message LoginRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.LoginRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this LoginRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for LoginRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace LoginRequest {

        /** Properties of a LoginRequest. */
        interface $Properties {

            /** LoginRequest phone */
            phone?: (string|null);

            /** LoginRequest guest */
            guest?: (boolean|null);

            /** LoginRequest serverId */
            serverId?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a LoginRequest. */
        type $Shape = net.LoginRequest.$Properties;
    }

    /**
     * Properties of a LoginResponse.
     * @deprecated Use net.LoginResponse.$Properties instead.
     */
    interface ILoginResponse extends net.LoginResponse.$Properties {
    }

    /** Represents a LoginResponse. */
    class LoginResponse {

        /**
         * Constructs a new LoginResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.LoginResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** LoginResponse accountId. */
        accountId: (number|Long);

        /** LoginResponse playerId. */
        playerId: (number|Long);

        /** LoginResponse serverId. */
        serverId: (number|Long);

        /** LoginResponse token. */
        token: string;

        /** LoginResponse expiresIn. */
        expiresIn: (number|Long);

        /** LoginResponse guest. */
        guest: boolean;

        /**
         * Creates a new LoginResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns LoginResponse instance
         */
        static create(properties: net.LoginResponse.$Shape): net.LoginResponse & net.LoginResponse.$Shape;
        static create(properties?: net.LoginResponse.$Properties): net.LoginResponse;

        /**
         * Encodes the specified LoginResponse message. Does not implicitly {@link net.LoginResponse.verify|verify} messages.
         * @param message LoginResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.LoginResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified LoginResponse message, length delimited. Does not implicitly {@link net.LoginResponse.verify|verify} messages.
         * @param message LoginResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.LoginResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a LoginResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.LoginResponse & net.LoginResponse.$Shape} LoginResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.LoginResponse & net.LoginResponse.$Shape;

        /**
         * Decodes a LoginResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.LoginResponse & net.LoginResponse.$Shape} LoginResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.LoginResponse & net.LoginResponse.$Shape;

        /**
         * Verifies a LoginResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a LoginResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns LoginResponse
         */
        static fromObject(object: { [k: string]: any }): net.LoginResponse;

        /**
         * Creates a plain object from a LoginResponse message. Also converts values to other types if specified.
         * @param message LoginResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.LoginResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this LoginResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for LoginResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace LoginResponse {

        /** Properties of a LoginResponse. */
        interface $Properties {

            /** LoginResponse accountId */
            accountId?: (number|Long|null);

            /** LoginResponse playerId */
            playerId?: (number|Long|null);

            /** LoginResponse serverId */
            serverId?: (number|Long|null);

            /** LoginResponse token */
            token?: (string|null);

            /** LoginResponse expiresIn */
            expiresIn?: (number|Long|null);

            /** LoginResponse guest */
            guest?: (boolean|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a LoginResponse. */
        type $Shape = net.LoginResponse.$Properties;
    }

    /**
     * Properties of a RealnameRequest.
     * @deprecated Use net.RealnameRequest.$Properties instead.
     */
    interface IRealnameRequest extends net.RealnameRequest.$Properties {
    }

    /** Represents a RealnameRequest. */
    class RealnameRequest {

        /**
         * Constructs a new RealnameRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.RealnameRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** RealnameRequest realnameId. */
        realnameId: string;

        /** RealnameRequest birthYm. */
        birthYm: string;

        /**
         * Creates a new RealnameRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RealnameRequest instance
         */
        static create(properties: net.RealnameRequest.$Shape): net.RealnameRequest & net.RealnameRequest.$Shape;
        static create(properties?: net.RealnameRequest.$Properties): net.RealnameRequest;

        /**
         * Encodes the specified RealnameRequest message. Does not implicitly {@link net.RealnameRequest.verify|verify} messages.
         * @param message RealnameRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.RealnameRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RealnameRequest message, length delimited. Does not implicitly {@link net.RealnameRequest.verify|verify} messages.
         * @param message RealnameRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.RealnameRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RealnameRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.RealnameRequest & net.RealnameRequest.$Shape} RealnameRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.RealnameRequest & net.RealnameRequest.$Shape;

        /**
         * Decodes a RealnameRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.RealnameRequest & net.RealnameRequest.$Shape} RealnameRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.RealnameRequest & net.RealnameRequest.$Shape;

        /**
         * Verifies a RealnameRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RealnameRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RealnameRequest
         */
        static fromObject(object: { [k: string]: any }): net.RealnameRequest;

        /**
         * Creates a plain object from a RealnameRequest message. Also converts values to other types if specified.
         * @param message RealnameRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.RealnameRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RealnameRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for RealnameRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace RealnameRequest {

        /** Properties of a RealnameRequest. */
        interface $Properties {

            /** RealnameRequest realnameId */
            realnameId?: (string|null);

            /** RealnameRequest birthYm */
            birthYm?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a RealnameRequest. */
        type $Shape = net.RealnameRequest.$Properties;
    }

    /**
     * Properties of a RealnameResponse.
     * @deprecated Use net.RealnameResponse.$Properties instead.
     */
    interface IRealnameResponse extends net.RealnameResponse.$Properties {
    }

    /** Represents a RealnameResponse. */
    class RealnameResponse {

        /**
         * Constructs a new RealnameResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.RealnameResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new RealnameResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RealnameResponse instance
         */
        static create(properties: net.RealnameResponse.$Shape): net.RealnameResponse & net.RealnameResponse.$Shape;
        static create(properties?: net.RealnameResponse.$Properties): net.RealnameResponse;

        /**
         * Encodes the specified RealnameResponse message. Does not implicitly {@link net.RealnameResponse.verify|verify} messages.
         * @param message RealnameResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.RealnameResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RealnameResponse message, length delimited. Does not implicitly {@link net.RealnameResponse.verify|verify} messages.
         * @param message RealnameResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.RealnameResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RealnameResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.RealnameResponse & net.RealnameResponse.$Shape} RealnameResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.RealnameResponse & net.RealnameResponse.$Shape;

        /**
         * Decodes a RealnameResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.RealnameResponse & net.RealnameResponse.$Shape} RealnameResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.RealnameResponse & net.RealnameResponse.$Shape;

        /**
         * Verifies a RealnameResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RealnameResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RealnameResponse
         */
        static fromObject(object: { [k: string]: any }): net.RealnameResponse;

        /**
         * Creates a plain object from a RealnameResponse message. Also converts values to other types if specified.
         * @param message RealnameResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.RealnameResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RealnameResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for RealnameResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace RealnameResponse {

        /** Properties of a RealnameResponse. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a RealnameResponse. */
        type $Shape = net.RealnameResponse.$Properties;
    }

    /**
     * Properties of a ProfileRequest.
     * @deprecated Use net.ProfileRequest.$Properties instead.
     */
    interface IProfileRequest extends net.ProfileRequest.$Properties {
    }

    /** Represents a ProfileRequest. */
    class ProfileRequest {

        /**
         * Constructs a new ProfileRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.ProfileRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new ProfileRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ProfileRequest instance
         */
        static create(properties: net.ProfileRequest.$Shape): net.ProfileRequest & net.ProfileRequest.$Shape;
        static create(properties?: net.ProfileRequest.$Properties): net.ProfileRequest;

        /**
         * Encodes the specified ProfileRequest message. Does not implicitly {@link net.ProfileRequest.verify|verify} messages.
         * @param message ProfileRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.ProfileRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ProfileRequest message, length delimited. Does not implicitly {@link net.ProfileRequest.verify|verify} messages.
         * @param message ProfileRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.ProfileRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ProfileRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.ProfileRequest & net.ProfileRequest.$Shape} ProfileRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.ProfileRequest & net.ProfileRequest.$Shape;

        /**
         * Decodes a ProfileRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.ProfileRequest & net.ProfileRequest.$Shape} ProfileRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.ProfileRequest & net.ProfileRequest.$Shape;

        /**
         * Verifies a ProfileRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ProfileRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ProfileRequest
         */
        static fromObject(object: { [k: string]: any }): net.ProfileRequest;

        /**
         * Creates a plain object from a ProfileRequest message. Also converts values to other types if specified.
         * @param message ProfileRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.ProfileRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ProfileRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for ProfileRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace ProfileRequest {

        /** Properties of a ProfileRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a ProfileRequest. */
        type $Shape = net.ProfileRequest.$Properties;
    }

    /**
     * Properties of a ProfileResponse.
     * @deprecated Use net.ProfileResponse.$Properties instead.
     */
    interface IProfileResponse extends net.ProfileResponse.$Properties {
    }

    /** Represents a ProfileResponse. */
    class ProfileResponse {

        /**
         * Constructs a new ProfileResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.ProfileResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** ProfileResponse playerId. */
        playerId: (number|Long);

        /** ProfileResponse accountId. */
        accountId: (number|Long);

        /** ProfileResponse name. */
        name: string;

        /** ProfileResponse level. */
        level: number;

        /** ProfileResponse exp. */
        exp: (number|Long);

        /** ProfileResponse power. */
        power: (number|Long);

        /** ProfileResponse serverId. */
        serverId: (number|Long);

        /** ProfileResponse configVersion. */
        configVersion: string;

        /** ProfileResponse realnameStatus. */
        realnameStatus: number;

        /** ProfileResponse birthYm. */
        birthYm: string;

        /** ProfileResponse wallet. */
        wallet?: (net.Wallet.$Properties|null);

        /**
         * Creates a new ProfileResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ProfileResponse instance
         */
        static create(properties: net.ProfileResponse.$Shape): net.ProfileResponse & net.ProfileResponse.$Shape;
        static create(properties?: net.ProfileResponse.$Properties): net.ProfileResponse;

        /**
         * Encodes the specified ProfileResponse message. Does not implicitly {@link net.ProfileResponse.verify|verify} messages.
         * @param message ProfileResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.ProfileResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ProfileResponse message, length delimited. Does not implicitly {@link net.ProfileResponse.verify|verify} messages.
         * @param message ProfileResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.ProfileResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a ProfileResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.ProfileResponse & net.ProfileResponse.$Shape} ProfileResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.ProfileResponse & net.ProfileResponse.$Shape;

        /**
         * Decodes a ProfileResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.ProfileResponse & net.ProfileResponse.$Shape} ProfileResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.ProfileResponse & net.ProfileResponse.$Shape;

        /**
         * Verifies a ProfileResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a ProfileResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ProfileResponse
         */
        static fromObject(object: { [k: string]: any }): net.ProfileResponse;

        /**
         * Creates a plain object from a ProfileResponse message. Also converts values to other types if specified.
         * @param message ProfileResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.ProfileResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ProfileResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for ProfileResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace ProfileResponse {

        /** Properties of a ProfileResponse. */
        interface $Properties {

            /** ProfileResponse playerId */
            playerId?: (number|Long|null);

            /** ProfileResponse accountId */
            accountId?: (number|Long|null);

            /** ProfileResponse name */
            name?: (string|null);

            /** ProfileResponse level */
            level?: (number|null);

            /** ProfileResponse exp */
            exp?: (number|Long|null);

            /** ProfileResponse power */
            power?: (number|Long|null);

            /** ProfileResponse serverId */
            serverId?: (number|Long|null);

            /** ProfileResponse configVersion */
            configVersion?: (string|null);

            /** ProfileResponse realnameStatus */
            realnameStatus?: (number|null);

            /** ProfileResponse birthYm */
            birthYm?: (string|null);

            /** ProfileResponse wallet */
            wallet?: (net.Wallet.$Properties|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a ProfileResponse. */
        type $Shape = net.ProfileResponse.$Properties;
    }

    /**
     * Properties of a LogoutRequest.
     * @deprecated Use net.LogoutRequest.$Properties instead.
     */
    interface ILogoutRequest extends net.LogoutRequest.$Properties {
    }

    /** Represents a LogoutRequest. */
    class LogoutRequest {

        /**
         * Constructs a new LogoutRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.LogoutRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new LogoutRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns LogoutRequest instance
         */
        static create(properties: net.LogoutRequest.$Shape): net.LogoutRequest & net.LogoutRequest.$Shape;
        static create(properties?: net.LogoutRequest.$Properties): net.LogoutRequest;

        /**
         * Encodes the specified LogoutRequest message. Does not implicitly {@link net.LogoutRequest.verify|verify} messages.
         * @param message LogoutRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.LogoutRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified LogoutRequest message, length delimited. Does not implicitly {@link net.LogoutRequest.verify|verify} messages.
         * @param message LogoutRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.LogoutRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a LogoutRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.LogoutRequest & net.LogoutRequest.$Shape} LogoutRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.LogoutRequest & net.LogoutRequest.$Shape;

        /**
         * Decodes a LogoutRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.LogoutRequest & net.LogoutRequest.$Shape} LogoutRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.LogoutRequest & net.LogoutRequest.$Shape;

        /**
         * Verifies a LogoutRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a LogoutRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns LogoutRequest
         */
        static fromObject(object: { [k: string]: any }): net.LogoutRequest;

        /**
         * Creates a plain object from a LogoutRequest message. Also converts values to other types if specified.
         * @param message LogoutRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.LogoutRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this LogoutRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for LogoutRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace LogoutRequest {

        /** Properties of a LogoutRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a LogoutRequest. */
        type $Shape = net.LogoutRequest.$Properties;
    }

    /**
     * Properties of a LogoutResponse.
     * @deprecated Use net.LogoutResponse.$Properties instead.
     */
    interface ILogoutResponse extends net.LogoutResponse.$Properties {
    }

    /** Represents a LogoutResponse. */
    class LogoutResponse {

        /**
         * Constructs a new LogoutResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.LogoutResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new LogoutResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns LogoutResponse instance
         */
        static create(properties: net.LogoutResponse.$Shape): net.LogoutResponse & net.LogoutResponse.$Shape;
        static create(properties?: net.LogoutResponse.$Properties): net.LogoutResponse;

        /**
         * Encodes the specified LogoutResponse message. Does not implicitly {@link net.LogoutResponse.verify|verify} messages.
         * @param message LogoutResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.LogoutResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified LogoutResponse message, length delimited. Does not implicitly {@link net.LogoutResponse.verify|verify} messages.
         * @param message LogoutResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.LogoutResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a LogoutResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.LogoutResponse & net.LogoutResponse.$Shape} LogoutResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.LogoutResponse & net.LogoutResponse.$Shape;

        /**
         * Decodes a LogoutResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.LogoutResponse & net.LogoutResponse.$Shape} LogoutResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.LogoutResponse & net.LogoutResponse.$Shape;

        /**
         * Verifies a LogoutResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a LogoutResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns LogoutResponse
         */
        static fromObject(object: { [k: string]: any }): net.LogoutResponse;

        /**
         * Creates a plain object from a LogoutResponse message. Also converts values to other types if specified.
         * @param message LogoutResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.LogoutResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this LogoutResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for LogoutResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace LogoutResponse {

        /** Properties of a LogoutResponse. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a LogoutResponse. */
        type $Shape = net.LogoutResponse.$Properties;
    }

    /**
     * Properties of a WsTicketRequest.
     * @deprecated Use net.WsTicketRequest.$Properties instead.
     */
    interface IWsTicketRequest extends net.WsTicketRequest.$Properties {
    }

    /** Represents a WsTicketRequest. */
    class WsTicketRequest {

        /**
         * Constructs a new WsTicketRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.WsTicketRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new WsTicketRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns WsTicketRequest instance
         */
        static create(properties: net.WsTicketRequest.$Shape): net.WsTicketRequest & net.WsTicketRequest.$Shape;
        static create(properties?: net.WsTicketRequest.$Properties): net.WsTicketRequest;

        /**
         * Encodes the specified WsTicketRequest message. Does not implicitly {@link net.WsTicketRequest.verify|verify} messages.
         * @param message WsTicketRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.WsTicketRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified WsTicketRequest message, length delimited. Does not implicitly {@link net.WsTicketRequest.verify|verify} messages.
         * @param message WsTicketRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.WsTicketRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a WsTicketRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.WsTicketRequest & net.WsTicketRequest.$Shape} WsTicketRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.WsTicketRequest & net.WsTicketRequest.$Shape;

        /**
         * Decodes a WsTicketRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.WsTicketRequest & net.WsTicketRequest.$Shape} WsTicketRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.WsTicketRequest & net.WsTicketRequest.$Shape;

        /**
         * Verifies a WsTicketRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a WsTicketRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns WsTicketRequest
         */
        static fromObject(object: { [k: string]: any }): net.WsTicketRequest;

        /**
         * Creates a plain object from a WsTicketRequest message. Also converts values to other types if specified.
         * @param message WsTicketRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.WsTicketRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this WsTicketRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for WsTicketRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace WsTicketRequest {

        /** Properties of a WsTicketRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a WsTicketRequest. */
        type $Shape = net.WsTicketRequest.$Properties;
    }

    /**
     * Properties of a WsTicketResponse.
     * @deprecated Use net.WsTicketResponse.$Properties instead.
     */
    interface IWsTicketResponse extends net.WsTicketResponse.$Properties {
    }

    /** Represents a WsTicketResponse. */
    class WsTicketResponse {

        /**
         * Constructs a new WsTicketResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.WsTicketResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** WsTicketResponse ticket. */
        ticket: string;

        /** WsTicketResponse expiresIn. */
        expiresIn: (number|Long);

        /**
         * Creates a new WsTicketResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns WsTicketResponse instance
         */
        static create(properties: net.WsTicketResponse.$Shape): net.WsTicketResponse & net.WsTicketResponse.$Shape;
        static create(properties?: net.WsTicketResponse.$Properties): net.WsTicketResponse;

        /**
         * Encodes the specified WsTicketResponse message. Does not implicitly {@link net.WsTicketResponse.verify|verify} messages.
         * @param message WsTicketResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.WsTicketResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified WsTicketResponse message, length delimited. Does not implicitly {@link net.WsTicketResponse.verify|verify} messages.
         * @param message WsTicketResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.WsTicketResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a WsTicketResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.WsTicketResponse & net.WsTicketResponse.$Shape} WsTicketResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.WsTicketResponse & net.WsTicketResponse.$Shape;

        /**
         * Decodes a WsTicketResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.WsTicketResponse & net.WsTicketResponse.$Shape} WsTicketResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.WsTicketResponse & net.WsTicketResponse.$Shape;

        /**
         * Verifies a WsTicketResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a WsTicketResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns WsTicketResponse
         */
        static fromObject(object: { [k: string]: any }): net.WsTicketResponse;

        /**
         * Creates a plain object from a WsTicketResponse message. Also converts values to other types if specified.
         * @param message WsTicketResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.WsTicketResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this WsTicketResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for WsTicketResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace WsTicketResponse {

        /** Properties of a WsTicketResponse. */
        interface $Properties {

            /** WsTicketResponse ticket */
            ticket?: (string|null);

            /** WsTicketResponse expiresIn */
            expiresIn?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a WsTicketResponse. */
        type $Shape = net.WsTicketResponse.$Properties;
    }

    /**
     * Properties of a Wallet.
     * @deprecated Use net.Wallet.$Properties instead.
     */
    interface IWallet extends net.Wallet.$Properties {
    }

    /** Represents a Wallet. */
    class Wallet {

        /**
         * Constructs a new Wallet.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.Wallet.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** Wallet coin. */
        coin: (number|Long);

        /** Wallet silver. */
        silver: (number|Long);

        /** Wallet stamina. */
        stamina: (number|Long);

        /** Wallet diamond. */
        diamond: (number|Long);

        /**
         * Creates a new Wallet instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Wallet instance
         */
        static create(properties: net.Wallet.$Shape): net.Wallet & net.Wallet.$Shape;
        static create(properties?: net.Wallet.$Properties): net.Wallet;

        /**
         * Encodes the specified Wallet message. Does not implicitly {@link net.Wallet.verify|verify} messages.
         * @param message Wallet message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.Wallet.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Wallet message, length delimited. Does not implicitly {@link net.Wallet.verify|verify} messages.
         * @param message Wallet message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.Wallet.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Wallet message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.Wallet & net.Wallet.$Shape} Wallet
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.Wallet & net.Wallet.$Shape;

        /**
         * Decodes a Wallet message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.Wallet & net.Wallet.$Shape} Wallet
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.Wallet & net.Wallet.$Shape;

        /**
         * Verifies a Wallet message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Wallet message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Wallet
         */
        static fromObject(object: { [k: string]: any }): net.Wallet;

        /**
         * Creates a plain object from a Wallet message. Also converts values to other types if specified.
         * @param message Wallet
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.Wallet, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Wallet to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for Wallet
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace Wallet {

        /** Properties of a Wallet. */
        interface $Properties {

            /** Wallet coin */
            coin?: (number|Long|null);

            /** Wallet silver */
            silver?: (number|Long|null);

            /** Wallet stamina */
            stamina?: (number|Long|null);

            /** Wallet diamond */
            diamond?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a Wallet. */
        type $Shape = net.Wallet.$Properties;
    }

    /**
     * Properties of a RewardItem.
     * @deprecated Use net.RewardItem.$Properties instead.
     */
    interface IRewardItem extends net.RewardItem.$Properties {
    }

    /** Represents a RewardItem. */
    class RewardItem {

        /**
         * Constructs a new RewardItem.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.RewardItem.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** RewardItem itemKey. */
        itemKey: string;

        /** RewardItem amount. */
        amount: (number|Long);

        /**
         * Creates a new RewardItem instance using the specified properties.
         * @param [properties] Properties to set
         * @returns RewardItem instance
         */
        static create(properties: net.RewardItem.$Shape): net.RewardItem & net.RewardItem.$Shape;
        static create(properties?: net.RewardItem.$Properties): net.RewardItem;

        /**
         * Encodes the specified RewardItem message. Does not implicitly {@link net.RewardItem.verify|verify} messages.
         * @param message RewardItem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.RewardItem.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified RewardItem message, length delimited. Does not implicitly {@link net.RewardItem.verify|verify} messages.
         * @param message RewardItem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.RewardItem.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a RewardItem message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.RewardItem & net.RewardItem.$Shape} RewardItem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.RewardItem & net.RewardItem.$Shape;

        /**
         * Decodes a RewardItem message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.RewardItem & net.RewardItem.$Shape} RewardItem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.RewardItem & net.RewardItem.$Shape;

        /**
         * Verifies a RewardItem message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a RewardItem message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns RewardItem
         */
        static fromObject(object: { [k: string]: any }): net.RewardItem;

        /**
         * Creates a plain object from a RewardItem message. Also converts values to other types if specified.
         * @param message RewardItem
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.RewardItem, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this RewardItem to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for RewardItem
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace RewardItem {

        /** Properties of a RewardItem. */
        interface $Properties {

            /** RewardItem itemKey */
            itemKey?: (string|null);

            /** RewardItem amount */
            amount?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a RewardItem. */
        type $Shape = net.RewardItem.$Properties;
    }

    /**
     * Properties of a BalanceItem.
     * @deprecated Use net.BalanceItem.$Properties instead.
     */
    interface IBalanceItem extends net.BalanceItem.$Properties {
    }

    /** Represents a BalanceItem. */
    class BalanceItem {

        /**
         * Constructs a new BalanceItem.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.BalanceItem.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BalanceItem key. */
        key: string;

        /** BalanceItem value. */
        value: (number|Long);

        /**
         * Creates a new BalanceItem instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BalanceItem instance
         */
        static create(properties: net.BalanceItem.$Shape): net.BalanceItem & net.BalanceItem.$Shape;
        static create(properties?: net.BalanceItem.$Properties): net.BalanceItem;

        /**
         * Encodes the specified BalanceItem message. Does not implicitly {@link net.BalanceItem.verify|verify} messages.
         * @param message BalanceItem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.BalanceItem.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BalanceItem message, length delimited. Does not implicitly {@link net.BalanceItem.verify|verify} messages.
         * @param message BalanceItem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.BalanceItem.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BalanceItem message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.BalanceItem & net.BalanceItem.$Shape} BalanceItem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.BalanceItem & net.BalanceItem.$Shape;

        /**
         * Decodes a BalanceItem message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.BalanceItem & net.BalanceItem.$Shape} BalanceItem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.BalanceItem & net.BalanceItem.$Shape;

        /**
         * Verifies a BalanceItem message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BalanceItem message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BalanceItem
         */
        static fromObject(object: { [k: string]: any }): net.BalanceItem;

        /**
         * Creates a plain object from a BalanceItem message. Also converts values to other types if specified.
         * @param message BalanceItem
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.BalanceItem, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BalanceItem to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BalanceItem
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BalanceItem {

        /** Properties of a BalanceItem. */
        interface $Properties {

            /** BalanceItem key */
            key?: (string|null);

            /** BalanceItem value */
            value?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BalanceItem. */
        type $Shape = net.BalanceItem.$Properties;
    }

    /**
     * Properties of an ItemEntry.
     * @deprecated Use net.ItemEntry.$Properties instead.
     */
    interface IItemEntry extends net.ItemEntry.$Properties {
    }

    /** Represents an ItemEntry. */
    class ItemEntry {

        /**
         * Constructs a new ItemEntry.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.ItemEntry.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** ItemEntry itemKey. */
        itemKey: string;

        /** ItemEntry count. */
        count: (number|Long);

        /**
         * Creates a new ItemEntry instance using the specified properties.
         * @param [properties] Properties to set
         * @returns ItemEntry instance
         */
        static create(properties: net.ItemEntry.$Shape): net.ItemEntry & net.ItemEntry.$Shape;
        static create(properties?: net.ItemEntry.$Properties): net.ItemEntry;

        /**
         * Encodes the specified ItemEntry message. Does not implicitly {@link net.ItemEntry.verify|verify} messages.
         * @param message ItemEntry message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.ItemEntry.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified ItemEntry message, length delimited. Does not implicitly {@link net.ItemEntry.verify|verify} messages.
         * @param message ItemEntry message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.ItemEntry.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an ItemEntry message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.ItemEntry & net.ItemEntry.$Shape} ItemEntry
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.ItemEntry & net.ItemEntry.$Shape;

        /**
         * Decodes an ItemEntry message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.ItemEntry & net.ItemEntry.$Shape} ItemEntry
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.ItemEntry & net.ItemEntry.$Shape;

        /**
         * Verifies an ItemEntry message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an ItemEntry message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns ItemEntry
         */
        static fromObject(object: { [k: string]: any }): net.ItemEntry;

        /**
         * Creates a plain object from an ItemEntry message. Also converts values to other types if specified.
         * @param message ItemEntry
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.ItemEntry, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this ItemEntry to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for ItemEntry
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace ItemEntry {

        /** Properties of an ItemEntry. */
        interface $Properties {

            /** ItemEntry itemKey */
            itemKey?: (string|null);

            /** ItemEntry count */
            count?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an ItemEntry. */
        type $Shape = net.ItemEntry.$Properties;
    }

    /**
     * Properties of a CardInstance.
     * @deprecated Use net.CardInstance.$Properties instead.
     */
    interface ICardInstance extends net.CardInstance.$Properties {
    }

    /** Represents a CardInstance. */
    class CardInstance {

        /**
         * Constructs a new CardInstance.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.CardInstance.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** CardInstance cardUid. */
        cardUid: (number|Long);

        /** CardInstance roleId. */
        roleId: number;

        /** CardInstance level. */
        level: number;

        /** CardInstance star. */
        star: number;

        /** CardInstance breakthrough. */
        breakthrough: number;

        /** CardInstance chosenCamp. */
        chosenCamp: string;

        /** CardInstance locked. */
        locked: boolean;

        /** CardInstance upgradeCost. */
        upgradeCost: (number|Long);

        /**
         * Creates a new CardInstance instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CardInstance instance
         */
        static create(properties: net.CardInstance.$Shape): net.CardInstance & net.CardInstance.$Shape;
        static create(properties?: net.CardInstance.$Properties): net.CardInstance;

        /**
         * Encodes the specified CardInstance message. Does not implicitly {@link net.CardInstance.verify|verify} messages.
         * @param message CardInstance message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.CardInstance.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CardInstance message, length delimited. Does not implicitly {@link net.CardInstance.verify|verify} messages.
         * @param message CardInstance message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.CardInstance.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CardInstance message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.CardInstance & net.CardInstance.$Shape} CardInstance
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.CardInstance & net.CardInstance.$Shape;

        /**
         * Decodes a CardInstance message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.CardInstance & net.CardInstance.$Shape} CardInstance
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.CardInstance & net.CardInstance.$Shape;

        /**
         * Verifies a CardInstance message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CardInstance message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CardInstance
         */
        static fromObject(object: { [k: string]: any }): net.CardInstance;

        /**
         * Creates a plain object from a CardInstance message. Also converts values to other types if specified.
         * @param message CardInstance
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.CardInstance, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CardInstance to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for CardInstance
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace CardInstance {

        /** Properties of a CardInstance. */
        interface $Properties {

            /** CardInstance cardUid */
            cardUid?: (number|Long|null);

            /** CardInstance roleId */
            roleId?: (number|null);

            /** CardInstance level */
            level?: (number|null);

            /** CardInstance star */
            star?: (number|null);

            /** CardInstance breakthrough */
            breakthrough?: (number|null);

            /** CardInstance chosenCamp */
            chosenCamp?: (string|null);

            /** CardInstance locked */
            locked?: (boolean|null);

            /** CardInstance upgradeCost */
            upgradeCost?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a CardInstance. */
        type $Shape = net.CardInstance.$Properties;
    }

    /**
     * Properties of a TrackRequest.
     * @deprecated Use net.TrackRequest.$Properties instead.
     */
    interface ITrackRequest extends net.TrackRequest.$Properties {
    }

    /** Represents a TrackRequest. */
    class TrackRequest {

        /**
         * Constructs a new TrackRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.TrackRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** TrackRequest clientVersion. */
        clientVersion: string;

        /** TrackRequest events. */
        events: net.TrackEvent.$Properties[];

        /**
         * Creates a new TrackRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TrackRequest instance
         */
        static create(properties: net.TrackRequest.$Shape): net.TrackRequest & net.TrackRequest.$Shape;
        static create(properties?: net.TrackRequest.$Properties): net.TrackRequest;

        /**
         * Encodes the specified TrackRequest message. Does not implicitly {@link net.TrackRequest.verify|verify} messages.
         * @param message TrackRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.TrackRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TrackRequest message, length delimited. Does not implicitly {@link net.TrackRequest.verify|verify} messages.
         * @param message TrackRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.TrackRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TrackRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.TrackRequest & net.TrackRequest.$Shape} TrackRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.TrackRequest & net.TrackRequest.$Shape;

        /**
         * Decodes a TrackRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.TrackRequest & net.TrackRequest.$Shape} TrackRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.TrackRequest & net.TrackRequest.$Shape;

        /**
         * Verifies a TrackRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TrackRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TrackRequest
         */
        static fromObject(object: { [k: string]: any }): net.TrackRequest;

        /**
         * Creates a plain object from a TrackRequest message. Also converts values to other types if specified.
         * @param message TrackRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.TrackRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TrackRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for TrackRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace TrackRequest {

        /** Properties of a TrackRequest. */
        interface $Properties {

            /** TrackRequest clientVersion */
            clientVersion?: (string|null);

            /** TrackRequest events */
            events?: (net.TrackEvent.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a TrackRequest. */
        type $Shape = net.TrackRequest.$Properties;
    }

    /**
     * Properties of a TrackEvent.
     * @deprecated Use net.TrackEvent.$Properties instead.
     */
    interface ITrackEvent extends net.TrackEvent.$Properties {
    }

    /** Represents a TrackEvent. */
    class TrackEvent {

        /**
         * Constructs a new TrackEvent.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.TrackEvent.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** TrackEvent name. */
        name: string;

        /** TrackEvent payload. */
        payload: string;

        /**
         * Creates a new TrackEvent instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TrackEvent instance
         */
        static create(properties: net.TrackEvent.$Shape): net.TrackEvent & net.TrackEvent.$Shape;
        static create(properties?: net.TrackEvent.$Properties): net.TrackEvent;

        /**
         * Encodes the specified TrackEvent message. Does not implicitly {@link net.TrackEvent.verify|verify} messages.
         * @param message TrackEvent message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.TrackEvent.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TrackEvent message, length delimited. Does not implicitly {@link net.TrackEvent.verify|verify} messages.
         * @param message TrackEvent message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.TrackEvent.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TrackEvent message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.TrackEvent & net.TrackEvent.$Shape} TrackEvent
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.TrackEvent & net.TrackEvent.$Shape;

        /**
         * Decodes a TrackEvent message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.TrackEvent & net.TrackEvent.$Shape} TrackEvent
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.TrackEvent & net.TrackEvent.$Shape;

        /**
         * Verifies a TrackEvent message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TrackEvent message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TrackEvent
         */
        static fromObject(object: { [k: string]: any }): net.TrackEvent;

        /**
         * Creates a plain object from a TrackEvent message. Also converts values to other types if specified.
         * @param message TrackEvent
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.TrackEvent, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TrackEvent to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for TrackEvent
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace TrackEvent {

        /** Properties of a TrackEvent. */
        interface $Properties {

            /** TrackEvent name */
            name?: (string|null);

            /** TrackEvent payload */
            payload?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a TrackEvent. */
        type $Shape = net.TrackEvent.$Properties;
    }

    /**
     * Properties of a TrackResponse.
     * @deprecated Use net.TrackResponse.$Properties instead.
     */
    interface ITrackResponse extends net.TrackResponse.$Properties {
    }

    /** Represents a TrackResponse. */
    class TrackResponse {

        /**
         * Constructs a new TrackResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.TrackResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** TrackResponse accepted. */
        accepted: (number|Long);

        /**
         * Creates a new TrackResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TrackResponse instance
         */
        static create(properties: net.TrackResponse.$Shape): net.TrackResponse & net.TrackResponse.$Shape;
        static create(properties?: net.TrackResponse.$Properties): net.TrackResponse;

        /**
         * Encodes the specified TrackResponse message. Does not implicitly {@link net.TrackResponse.verify|verify} messages.
         * @param message TrackResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.TrackResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TrackResponse message, length delimited. Does not implicitly {@link net.TrackResponse.verify|verify} messages.
         * @param message TrackResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.TrackResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TrackResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.TrackResponse & net.TrackResponse.$Shape} TrackResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.TrackResponse & net.TrackResponse.$Shape;

        /**
         * Decodes a TrackResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.TrackResponse & net.TrackResponse.$Shape} TrackResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.TrackResponse & net.TrackResponse.$Shape;

        /**
         * Verifies a TrackResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TrackResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TrackResponse
         */
        static fromObject(object: { [k: string]: any }): net.TrackResponse;

        /**
         * Creates a plain object from a TrackResponse message. Also converts values to other types if specified.
         * @param message TrackResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.TrackResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TrackResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for TrackResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace TrackResponse {

        /** Properties of a TrackResponse. */
        interface $Properties {

            /** TrackResponse accepted */
            accepted?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a TrackResponse. */
        type $Shape = net.TrackResponse.$Properties;
    }

    /**
     * Properties of a BagQueryRequest.
     * @deprecated Use net.BagQueryRequest.$Properties instead.
     */
    interface IBagQueryRequest extends net.BagQueryRequest.$Properties {
    }

    /** Represents a BagQueryRequest. */
    class BagQueryRequest {

        /**
         * Constructs a new BagQueryRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.BagQueryRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new BagQueryRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BagQueryRequest instance
         */
        static create(properties: net.BagQueryRequest.$Shape): net.BagQueryRequest & net.BagQueryRequest.$Shape;
        static create(properties?: net.BagQueryRequest.$Properties): net.BagQueryRequest;

        /**
         * Encodes the specified BagQueryRequest message. Does not implicitly {@link net.BagQueryRequest.verify|verify} messages.
         * @param message BagQueryRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.BagQueryRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BagQueryRequest message, length delimited. Does not implicitly {@link net.BagQueryRequest.verify|verify} messages.
         * @param message BagQueryRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.BagQueryRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BagQueryRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.BagQueryRequest & net.BagQueryRequest.$Shape} BagQueryRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.BagQueryRequest & net.BagQueryRequest.$Shape;

        /**
         * Decodes a BagQueryRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.BagQueryRequest & net.BagQueryRequest.$Shape} BagQueryRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.BagQueryRequest & net.BagQueryRequest.$Shape;

        /**
         * Verifies a BagQueryRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BagQueryRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BagQueryRequest
         */
        static fromObject(object: { [k: string]: any }): net.BagQueryRequest;

        /**
         * Creates a plain object from a BagQueryRequest message. Also converts values to other types if specified.
         * @param message BagQueryRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.BagQueryRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BagQueryRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BagQueryRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BagQueryRequest {

        /** Properties of a BagQueryRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BagQueryRequest. */
        type $Shape = net.BagQueryRequest.$Properties;
    }

    /**
     * Properties of a BagQueryResponse.
     * @deprecated Use net.BagQueryResponse.$Properties instead.
     */
    interface IBagQueryResponse extends net.BagQueryResponse.$Properties {
    }

    /** Represents a BagQueryResponse. */
    class BagQueryResponse {

        /**
         * Constructs a new BagQueryResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.BagQueryResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BagQueryResponse wallet. */
        wallet?: (net.Wallet.$Properties|null);

        /** BagQueryResponse items. */
        items: net.ItemEntry.$Properties[];

        /**
         * Creates a new BagQueryResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BagQueryResponse instance
         */
        static create(properties: net.BagQueryResponse.$Shape): net.BagQueryResponse & net.BagQueryResponse.$Shape;
        static create(properties?: net.BagQueryResponse.$Properties): net.BagQueryResponse;

        /**
         * Encodes the specified BagQueryResponse message. Does not implicitly {@link net.BagQueryResponse.verify|verify} messages.
         * @param message BagQueryResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.BagQueryResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BagQueryResponse message, length delimited. Does not implicitly {@link net.BagQueryResponse.verify|verify} messages.
         * @param message BagQueryResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.BagQueryResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BagQueryResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.BagQueryResponse & net.BagQueryResponse.$Shape} BagQueryResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.BagQueryResponse & net.BagQueryResponse.$Shape;

        /**
         * Decodes a BagQueryResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.BagQueryResponse & net.BagQueryResponse.$Shape} BagQueryResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.BagQueryResponse & net.BagQueryResponse.$Shape;

        /**
         * Verifies a BagQueryResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BagQueryResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BagQueryResponse
         */
        static fromObject(object: { [k: string]: any }): net.BagQueryResponse;

        /**
         * Creates a plain object from a BagQueryResponse message. Also converts values to other types if specified.
         * @param message BagQueryResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.BagQueryResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BagQueryResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BagQueryResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BagQueryResponse {

        /** Properties of a BagQueryResponse. */
        interface $Properties {

            /** BagQueryResponse wallet */
            wallet?: (net.Wallet.$Properties|null);

            /** BagQueryResponse items */
            items?: (net.ItemEntry.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BagQueryResponse. */
        type $Shape = net.BagQueryResponse.$Properties;
    }

    /**
     * Properties of an AssetLogRequest.
     * @deprecated Use net.AssetLogRequest.$Properties instead.
     */
    interface IAssetLogRequest extends net.AssetLogRequest.$Properties {
    }

    /** Represents an AssetLogRequest. */
    class AssetLogRequest {

        /**
         * Constructs a new AssetLogRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.AssetLogRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** AssetLogRequest itemKey. */
        itemKey: string;

        /** AssetLogRequest limit. */
        limit: number;

        /**
         * Creates a new AssetLogRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns AssetLogRequest instance
         */
        static create(properties: net.AssetLogRequest.$Shape): net.AssetLogRequest & net.AssetLogRequest.$Shape;
        static create(properties?: net.AssetLogRequest.$Properties): net.AssetLogRequest;

        /**
         * Encodes the specified AssetLogRequest message. Does not implicitly {@link net.AssetLogRequest.verify|verify} messages.
         * @param message AssetLogRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.AssetLogRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified AssetLogRequest message, length delimited. Does not implicitly {@link net.AssetLogRequest.verify|verify} messages.
         * @param message AssetLogRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.AssetLogRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an AssetLogRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.AssetLogRequest & net.AssetLogRequest.$Shape} AssetLogRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.AssetLogRequest & net.AssetLogRequest.$Shape;

        /**
         * Decodes an AssetLogRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.AssetLogRequest & net.AssetLogRequest.$Shape} AssetLogRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.AssetLogRequest & net.AssetLogRequest.$Shape;

        /**
         * Verifies an AssetLogRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an AssetLogRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns AssetLogRequest
         */
        static fromObject(object: { [k: string]: any }): net.AssetLogRequest;

        /**
         * Creates a plain object from an AssetLogRequest message. Also converts values to other types if specified.
         * @param message AssetLogRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.AssetLogRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this AssetLogRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for AssetLogRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace AssetLogRequest {

        /** Properties of an AssetLogRequest. */
        interface $Properties {

            /** AssetLogRequest itemKey */
            itemKey?: (string|null);

            /** AssetLogRequest limit */
            limit?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an AssetLogRequest. */
        type $Shape = net.AssetLogRequest.$Properties;
    }

    /**
     * Properties of an AssetLogRow.
     * @deprecated Use net.AssetLogRow.$Properties instead.
     */
    interface IAssetLogRow extends net.AssetLogRow.$Properties {
    }

    /** Represents an AssetLogRow. */
    class AssetLogRow {

        /**
         * Constructs a new AssetLogRow.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.AssetLogRow.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** AssetLogRow itemKey. */
        itemKey: string;

        /** AssetLogRow delta. */
        delta: (number|Long);

        /** AssetLogRow balanceBefore. */
        balanceBefore: (number|Long);

        /** AssetLogRow balance. */
        balance: (number|Long);

        /** AssetLogRow reason. */
        reason: string;

        /** AssetLogRow rid. */
        rid: string;

        /** AssetLogRow createdAt. */
        createdAt: (number|Long);

        /**
         * Creates a new AssetLogRow instance using the specified properties.
         * @param [properties] Properties to set
         * @returns AssetLogRow instance
         */
        static create(properties: net.AssetLogRow.$Shape): net.AssetLogRow & net.AssetLogRow.$Shape;
        static create(properties?: net.AssetLogRow.$Properties): net.AssetLogRow;

        /**
         * Encodes the specified AssetLogRow message. Does not implicitly {@link net.AssetLogRow.verify|verify} messages.
         * @param message AssetLogRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.AssetLogRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified AssetLogRow message, length delimited. Does not implicitly {@link net.AssetLogRow.verify|verify} messages.
         * @param message AssetLogRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.AssetLogRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an AssetLogRow message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.AssetLogRow & net.AssetLogRow.$Shape} AssetLogRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.AssetLogRow & net.AssetLogRow.$Shape;

        /**
         * Decodes an AssetLogRow message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.AssetLogRow & net.AssetLogRow.$Shape} AssetLogRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.AssetLogRow & net.AssetLogRow.$Shape;

        /**
         * Verifies an AssetLogRow message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an AssetLogRow message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns AssetLogRow
         */
        static fromObject(object: { [k: string]: any }): net.AssetLogRow;

        /**
         * Creates a plain object from an AssetLogRow message. Also converts values to other types if specified.
         * @param message AssetLogRow
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.AssetLogRow, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this AssetLogRow to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for AssetLogRow
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace AssetLogRow {

        /** Properties of an AssetLogRow. */
        interface $Properties {

            /** AssetLogRow itemKey */
            itemKey?: (string|null);

            /** AssetLogRow delta */
            delta?: (number|Long|null);

            /** AssetLogRow balanceBefore */
            balanceBefore?: (number|Long|null);

            /** AssetLogRow balance */
            balance?: (number|Long|null);

            /** AssetLogRow reason */
            reason?: (string|null);

            /** AssetLogRow rid */
            rid?: (string|null);

            /** AssetLogRow createdAt */
            createdAt?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an AssetLogRow. */
        type $Shape = net.AssetLogRow.$Properties;
    }

    /**
     * Properties of an AssetLogResponse.
     * @deprecated Use net.AssetLogResponse.$Properties instead.
     */
    interface IAssetLogResponse extends net.AssetLogResponse.$Properties {
    }

    /** Represents an AssetLogResponse. */
    class AssetLogResponse {

        /**
         * Constructs a new AssetLogResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.AssetLogResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** AssetLogResponse rows. */
        rows: net.AssetLogRow.$Properties[];

        /**
         * Creates a new AssetLogResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns AssetLogResponse instance
         */
        static create(properties: net.AssetLogResponse.$Shape): net.AssetLogResponse & net.AssetLogResponse.$Shape;
        static create(properties?: net.AssetLogResponse.$Properties): net.AssetLogResponse;

        /**
         * Encodes the specified AssetLogResponse message. Does not implicitly {@link net.AssetLogResponse.verify|verify} messages.
         * @param message AssetLogResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.AssetLogResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified AssetLogResponse message, length delimited. Does not implicitly {@link net.AssetLogResponse.verify|verify} messages.
         * @param message AssetLogResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.AssetLogResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an AssetLogResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.AssetLogResponse & net.AssetLogResponse.$Shape} AssetLogResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.AssetLogResponse & net.AssetLogResponse.$Shape;

        /**
         * Decodes an AssetLogResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.AssetLogResponse & net.AssetLogResponse.$Shape} AssetLogResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.AssetLogResponse & net.AssetLogResponse.$Shape;

        /**
         * Verifies an AssetLogResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an AssetLogResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns AssetLogResponse
         */
        static fromObject(object: { [k: string]: any }): net.AssetLogResponse;

        /**
         * Creates a plain object from an AssetLogResponse message. Also converts values to other types if specified.
         * @param message AssetLogResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.AssetLogResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this AssetLogResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for AssetLogResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace AssetLogResponse {

        /** Properties of an AssetLogResponse. */
        interface $Properties {

            /** AssetLogResponse rows */
            rows?: (net.AssetLogRow.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an AssetLogResponse. */
        type $Shape = net.AssetLogResponse.$Properties;
    }

    /**
     * Properties of a PlayerInitRequest.
     * @deprecated Use net.PlayerInitRequest.$Properties instead.
     */
    interface IPlayerInitRequest extends net.PlayerInitRequest.$Properties {
    }

    /** Represents a PlayerInitRequest. */
    class PlayerInitRequest {

        /**
         * Constructs a new PlayerInitRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PlayerInitRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PlayerInitRequest profession. */
        profession: string;

        /** PlayerInitRequest camp. */
        camp: string;

        /**
         * Creates a new PlayerInitRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PlayerInitRequest instance
         */
        static create(properties: net.PlayerInitRequest.$Shape): net.PlayerInitRequest & net.PlayerInitRequest.$Shape;
        static create(properties?: net.PlayerInitRequest.$Properties): net.PlayerInitRequest;

        /**
         * Encodes the specified PlayerInitRequest message. Does not implicitly {@link net.PlayerInitRequest.verify|verify} messages.
         * @param message PlayerInitRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PlayerInitRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PlayerInitRequest message, length delimited. Does not implicitly {@link net.PlayerInitRequest.verify|verify} messages.
         * @param message PlayerInitRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PlayerInitRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PlayerInitRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PlayerInitRequest & net.PlayerInitRequest.$Shape} PlayerInitRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PlayerInitRequest & net.PlayerInitRequest.$Shape;

        /**
         * Decodes a PlayerInitRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PlayerInitRequest & net.PlayerInitRequest.$Shape} PlayerInitRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PlayerInitRequest & net.PlayerInitRequest.$Shape;

        /**
         * Verifies a PlayerInitRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PlayerInitRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PlayerInitRequest
         */
        static fromObject(object: { [k: string]: any }): net.PlayerInitRequest;

        /**
         * Creates a plain object from a PlayerInitRequest message. Also converts values to other types if specified.
         * @param message PlayerInitRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PlayerInitRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PlayerInitRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PlayerInitRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PlayerInitRequest {

        /** Properties of a PlayerInitRequest. */
        interface $Properties {

            /** PlayerInitRequest profession */
            profession?: (string|null);

            /** PlayerInitRequest camp */
            camp?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PlayerInitRequest. */
        type $Shape = net.PlayerInitRequest.$Properties;
    }

    /**
     * Properties of a PlayerInitResponse.
     * @deprecated Use net.PlayerInitResponse.$Properties instead.
     */
    interface IPlayerInitResponse extends net.PlayerInitResponse.$Properties {
    }

    /** Represents a PlayerInitResponse. */
    class PlayerInitResponse {

        /**
         * Constructs a new PlayerInitResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PlayerInitResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PlayerInitResponse lordRoleId. */
        lordRoleId: number;

        /** PlayerInitResponse lordProfession. */
        lordProfession: string;

        /** PlayerInitResponse camp. */
        camp: string;

        /** PlayerInitResponse linkedCardUid. */
        linkedCardUid: (number|Long);

        /** PlayerInitResponse initialCardRoleId. */
        initialCardRoleId: number;

        /**
         * Creates a new PlayerInitResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PlayerInitResponse instance
         */
        static create(properties: net.PlayerInitResponse.$Shape): net.PlayerInitResponse & net.PlayerInitResponse.$Shape;
        static create(properties?: net.PlayerInitResponse.$Properties): net.PlayerInitResponse;

        /**
         * Encodes the specified PlayerInitResponse message. Does not implicitly {@link net.PlayerInitResponse.verify|verify} messages.
         * @param message PlayerInitResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PlayerInitResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PlayerInitResponse message, length delimited. Does not implicitly {@link net.PlayerInitResponse.verify|verify} messages.
         * @param message PlayerInitResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PlayerInitResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PlayerInitResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PlayerInitResponse & net.PlayerInitResponse.$Shape} PlayerInitResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PlayerInitResponse & net.PlayerInitResponse.$Shape;

        /**
         * Decodes a PlayerInitResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PlayerInitResponse & net.PlayerInitResponse.$Shape} PlayerInitResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PlayerInitResponse & net.PlayerInitResponse.$Shape;

        /**
         * Verifies a PlayerInitResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PlayerInitResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PlayerInitResponse
         */
        static fromObject(object: { [k: string]: any }): net.PlayerInitResponse;

        /**
         * Creates a plain object from a PlayerInitResponse message. Also converts values to other types if specified.
         * @param message PlayerInitResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PlayerInitResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PlayerInitResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PlayerInitResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PlayerInitResponse {

        /** Properties of a PlayerInitResponse. */
        interface $Properties {

            /** PlayerInitResponse lordRoleId */
            lordRoleId?: (number|null);

            /** PlayerInitResponse lordProfession */
            lordProfession?: (string|null);

            /** PlayerInitResponse camp */
            camp?: (string|null);

            /** PlayerInitResponse linkedCardUid */
            linkedCardUid?: (number|Long|null);

            /** PlayerInitResponse initialCardRoleId */
            initialCardRoleId?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PlayerInitResponse. */
        type $Shape = net.PlayerInitResponse.$Properties;
    }

    /**
     * Properties of a PlayerCardsRequest.
     * @deprecated Use net.PlayerCardsRequest.$Properties instead.
     */
    interface IPlayerCardsRequest extends net.PlayerCardsRequest.$Properties {
    }

    /** Represents a PlayerCardsRequest. */
    class PlayerCardsRequest {

        /**
         * Constructs a new PlayerCardsRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PlayerCardsRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new PlayerCardsRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PlayerCardsRequest instance
         */
        static create(properties: net.PlayerCardsRequest.$Shape): net.PlayerCardsRequest & net.PlayerCardsRequest.$Shape;
        static create(properties?: net.PlayerCardsRequest.$Properties): net.PlayerCardsRequest;

        /**
         * Encodes the specified PlayerCardsRequest message. Does not implicitly {@link net.PlayerCardsRequest.verify|verify} messages.
         * @param message PlayerCardsRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PlayerCardsRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PlayerCardsRequest message, length delimited. Does not implicitly {@link net.PlayerCardsRequest.verify|verify} messages.
         * @param message PlayerCardsRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PlayerCardsRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PlayerCardsRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PlayerCardsRequest & net.PlayerCardsRequest.$Shape} PlayerCardsRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PlayerCardsRequest & net.PlayerCardsRequest.$Shape;

        /**
         * Decodes a PlayerCardsRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PlayerCardsRequest & net.PlayerCardsRequest.$Shape} PlayerCardsRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PlayerCardsRequest & net.PlayerCardsRequest.$Shape;

        /**
         * Verifies a PlayerCardsRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PlayerCardsRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PlayerCardsRequest
         */
        static fromObject(object: { [k: string]: any }): net.PlayerCardsRequest;

        /**
         * Creates a plain object from a PlayerCardsRequest message. Also converts values to other types if specified.
         * @param message PlayerCardsRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PlayerCardsRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PlayerCardsRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PlayerCardsRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PlayerCardsRequest {

        /** Properties of a PlayerCardsRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PlayerCardsRequest. */
        type $Shape = net.PlayerCardsRequest.$Properties;
    }

    /**
     * Properties of a PlayerCardsResponse.
     * @deprecated Use net.PlayerCardsResponse.$Properties instead.
     */
    interface IPlayerCardsResponse extends net.PlayerCardsResponse.$Properties {
    }

    /** Represents a PlayerCardsResponse. */
    class PlayerCardsResponse {

        /**
         * Constructs a new PlayerCardsResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PlayerCardsResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PlayerCardsResponse cards. */
        cards: net.CardInstance.$Properties[];

        /**
         * Creates a new PlayerCardsResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PlayerCardsResponse instance
         */
        static create(properties: net.PlayerCardsResponse.$Shape): net.PlayerCardsResponse & net.PlayerCardsResponse.$Shape;
        static create(properties?: net.PlayerCardsResponse.$Properties): net.PlayerCardsResponse;

        /**
         * Encodes the specified PlayerCardsResponse message. Does not implicitly {@link net.PlayerCardsResponse.verify|verify} messages.
         * @param message PlayerCardsResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PlayerCardsResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PlayerCardsResponse message, length delimited. Does not implicitly {@link net.PlayerCardsResponse.verify|verify} messages.
         * @param message PlayerCardsResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PlayerCardsResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PlayerCardsResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PlayerCardsResponse & net.PlayerCardsResponse.$Shape} PlayerCardsResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PlayerCardsResponse & net.PlayerCardsResponse.$Shape;

        /**
         * Decodes a PlayerCardsResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PlayerCardsResponse & net.PlayerCardsResponse.$Shape} PlayerCardsResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PlayerCardsResponse & net.PlayerCardsResponse.$Shape;

        /**
         * Verifies a PlayerCardsResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PlayerCardsResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PlayerCardsResponse
         */
        static fromObject(object: { [k: string]: any }): net.PlayerCardsResponse;

        /**
         * Creates a plain object from a PlayerCardsResponse message. Also converts values to other types if specified.
         * @param message PlayerCardsResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PlayerCardsResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PlayerCardsResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PlayerCardsResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PlayerCardsResponse {

        /** Properties of a PlayerCardsResponse. */
        interface $Properties {

            /** PlayerCardsResponse cards */
            cards?: (net.CardInstance.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PlayerCardsResponse. */
        type $Shape = net.PlayerCardsResponse.$Properties;
    }

    /**
     * Properties of a PlayerLordRequest.
     * @deprecated Use net.PlayerLordRequest.$Properties instead.
     */
    interface IPlayerLordRequest extends net.PlayerLordRequest.$Properties {
    }

    /** Represents a PlayerLordRequest. */
    class PlayerLordRequest {

        /**
         * Constructs a new PlayerLordRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PlayerLordRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new PlayerLordRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PlayerLordRequest instance
         */
        static create(properties: net.PlayerLordRequest.$Shape): net.PlayerLordRequest & net.PlayerLordRequest.$Shape;
        static create(properties?: net.PlayerLordRequest.$Properties): net.PlayerLordRequest;

        /**
         * Encodes the specified PlayerLordRequest message. Does not implicitly {@link net.PlayerLordRequest.verify|verify} messages.
         * @param message PlayerLordRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PlayerLordRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PlayerLordRequest message, length delimited. Does not implicitly {@link net.PlayerLordRequest.verify|verify} messages.
         * @param message PlayerLordRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PlayerLordRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PlayerLordRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PlayerLordRequest & net.PlayerLordRequest.$Shape} PlayerLordRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PlayerLordRequest & net.PlayerLordRequest.$Shape;

        /**
         * Decodes a PlayerLordRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PlayerLordRequest & net.PlayerLordRequest.$Shape} PlayerLordRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PlayerLordRequest & net.PlayerLordRequest.$Shape;

        /**
         * Verifies a PlayerLordRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PlayerLordRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PlayerLordRequest
         */
        static fromObject(object: { [k: string]: any }): net.PlayerLordRequest;

        /**
         * Creates a plain object from a PlayerLordRequest message. Also converts values to other types if specified.
         * @param message PlayerLordRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PlayerLordRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PlayerLordRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PlayerLordRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PlayerLordRequest {

        /** Properties of a PlayerLordRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PlayerLordRequest. */
        type $Shape = net.PlayerLordRequest.$Properties;
    }

    /**
     * Properties of a PlayerLordResponse.
     * @deprecated Use net.PlayerLordResponse.$Properties instead.
     */
    interface IPlayerLordResponse extends net.PlayerLordResponse.$Properties {
    }

    /** Represents a PlayerLordResponse. */
    class PlayerLordResponse {

        /**
         * Constructs a new PlayerLordResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PlayerLordResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PlayerLordResponse lookId. */
        lookId: number;

        /** PlayerLordResponse linkedCardUid. */
        linkedCardUid: (number|Long);

        /** PlayerLordResponse camp. */
        camp: string;

        /** PlayerLordResponse breakthrough. */
        breakthrough: number;

        /** PlayerLordResponse resetCount. */
        resetCount: number;

        /** PlayerLordResponse linkedProfession. */
        linkedProfession: string;

        /** PlayerLordResponse linkedLevel. */
        linkedLevel: number;

        /**
         * Creates a new PlayerLordResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PlayerLordResponse instance
         */
        static create(properties: net.PlayerLordResponse.$Shape): net.PlayerLordResponse & net.PlayerLordResponse.$Shape;
        static create(properties?: net.PlayerLordResponse.$Properties): net.PlayerLordResponse;

        /**
         * Encodes the specified PlayerLordResponse message. Does not implicitly {@link net.PlayerLordResponse.verify|verify} messages.
         * @param message PlayerLordResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PlayerLordResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PlayerLordResponse message, length delimited. Does not implicitly {@link net.PlayerLordResponse.verify|verify} messages.
         * @param message PlayerLordResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PlayerLordResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PlayerLordResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PlayerLordResponse & net.PlayerLordResponse.$Shape} PlayerLordResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PlayerLordResponse & net.PlayerLordResponse.$Shape;

        /**
         * Decodes a PlayerLordResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PlayerLordResponse & net.PlayerLordResponse.$Shape} PlayerLordResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PlayerLordResponse & net.PlayerLordResponse.$Shape;

        /**
         * Verifies a PlayerLordResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PlayerLordResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PlayerLordResponse
         */
        static fromObject(object: { [k: string]: any }): net.PlayerLordResponse;

        /**
         * Creates a plain object from a PlayerLordResponse message. Also converts values to other types if specified.
         * @param message PlayerLordResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PlayerLordResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PlayerLordResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PlayerLordResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PlayerLordResponse {

        /** Properties of a PlayerLordResponse. */
        interface $Properties {

            /** PlayerLordResponse lookId */
            lookId?: (number|null);

            /** PlayerLordResponse linkedCardUid */
            linkedCardUid?: (number|Long|null);

            /** PlayerLordResponse camp */
            camp?: (string|null);

            /** PlayerLordResponse breakthrough */
            breakthrough?: (number|null);

            /** PlayerLordResponse resetCount */
            resetCount?: (number|null);

            /** PlayerLordResponse linkedProfession */
            linkedProfession?: (string|null);

            /** PlayerLordResponse linkedLevel */
            linkedLevel?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PlayerLordResponse. */
        type $Shape = net.PlayerLordResponse.$Properties;
    }

    /**
     * Properties of a CardListRequest.
     * @deprecated Use net.CardListRequest.$Properties instead.
     */
    interface ICardListRequest extends net.CardListRequest.$Properties {
    }

    /** Represents a CardListRequest. */
    class CardListRequest {

        /**
         * Constructs a new CardListRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.CardListRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new CardListRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CardListRequest instance
         */
        static create(properties: net.CardListRequest.$Shape): net.CardListRequest & net.CardListRequest.$Shape;
        static create(properties?: net.CardListRequest.$Properties): net.CardListRequest;

        /**
         * Encodes the specified CardListRequest message. Does not implicitly {@link net.CardListRequest.verify|verify} messages.
         * @param message CardListRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.CardListRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CardListRequest message, length delimited. Does not implicitly {@link net.CardListRequest.verify|verify} messages.
         * @param message CardListRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.CardListRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CardListRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.CardListRequest & net.CardListRequest.$Shape} CardListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.CardListRequest & net.CardListRequest.$Shape;

        /**
         * Decodes a CardListRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.CardListRequest & net.CardListRequest.$Shape} CardListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.CardListRequest & net.CardListRequest.$Shape;

        /**
         * Verifies a CardListRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CardListRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CardListRequest
         */
        static fromObject(object: { [k: string]: any }): net.CardListRequest;

        /**
         * Creates a plain object from a CardListRequest message. Also converts values to other types if specified.
         * @param message CardListRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.CardListRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CardListRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for CardListRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace CardListRequest {

        /** Properties of a CardListRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a CardListRequest. */
        type $Shape = net.CardListRequest.$Properties;
    }

    /**
     * Properties of a CardListResponse.
     * @deprecated Use net.CardListResponse.$Properties instead.
     */
    interface ICardListResponse extends net.CardListResponse.$Properties {
    }

    /** Represents a CardListResponse. */
    class CardListResponse {

        /**
         * Constructs a new CardListResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.CardListResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** CardListResponse cards. */
        cards: net.CardInstance.$Properties[];

        /**
         * Creates a new CardListResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CardListResponse instance
         */
        static create(properties: net.CardListResponse.$Shape): net.CardListResponse & net.CardListResponse.$Shape;
        static create(properties?: net.CardListResponse.$Properties): net.CardListResponse;

        /**
         * Encodes the specified CardListResponse message. Does not implicitly {@link net.CardListResponse.verify|verify} messages.
         * @param message CardListResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.CardListResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CardListResponse message, length delimited. Does not implicitly {@link net.CardListResponse.verify|verify} messages.
         * @param message CardListResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.CardListResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CardListResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.CardListResponse & net.CardListResponse.$Shape} CardListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.CardListResponse & net.CardListResponse.$Shape;

        /**
         * Decodes a CardListResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.CardListResponse & net.CardListResponse.$Shape} CardListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.CardListResponse & net.CardListResponse.$Shape;

        /**
         * Verifies a CardListResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CardListResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CardListResponse
         */
        static fromObject(object: { [k: string]: any }): net.CardListResponse;

        /**
         * Creates a plain object from a CardListResponse message. Also converts values to other types if specified.
         * @param message CardListResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.CardListResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CardListResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for CardListResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace CardListResponse {

        /** Properties of a CardListResponse. */
        interface $Properties {

            /** CardListResponse cards */
            cards?: (net.CardInstance.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a CardListResponse. */
        type $Shape = net.CardListResponse.$Properties;
    }

    /**
     * Properties of a CardUpgradeRequest.
     * @deprecated Use net.CardUpgradeRequest.$Properties instead.
     */
    interface ICardUpgradeRequest extends net.CardUpgradeRequest.$Properties {
    }

    /** Represents a CardUpgradeRequest. */
    class CardUpgradeRequest {

        /**
         * Constructs a new CardUpgradeRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.CardUpgradeRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** CardUpgradeRequest cardUid. */
        cardUid: (number|Long);

        /** CardUpgradeRequest rid. */
        rid: string;

        /**
         * Creates a new CardUpgradeRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CardUpgradeRequest instance
         */
        static create(properties: net.CardUpgradeRequest.$Shape): net.CardUpgradeRequest & net.CardUpgradeRequest.$Shape;
        static create(properties?: net.CardUpgradeRequest.$Properties): net.CardUpgradeRequest;

        /**
         * Encodes the specified CardUpgradeRequest message. Does not implicitly {@link net.CardUpgradeRequest.verify|verify} messages.
         * @param message CardUpgradeRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.CardUpgradeRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CardUpgradeRequest message, length delimited. Does not implicitly {@link net.CardUpgradeRequest.verify|verify} messages.
         * @param message CardUpgradeRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.CardUpgradeRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CardUpgradeRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.CardUpgradeRequest & net.CardUpgradeRequest.$Shape} CardUpgradeRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.CardUpgradeRequest & net.CardUpgradeRequest.$Shape;

        /**
         * Decodes a CardUpgradeRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.CardUpgradeRequest & net.CardUpgradeRequest.$Shape} CardUpgradeRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.CardUpgradeRequest & net.CardUpgradeRequest.$Shape;

        /**
         * Verifies a CardUpgradeRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CardUpgradeRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CardUpgradeRequest
         */
        static fromObject(object: { [k: string]: any }): net.CardUpgradeRequest;

        /**
         * Creates a plain object from a CardUpgradeRequest message. Also converts values to other types if specified.
         * @param message CardUpgradeRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.CardUpgradeRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CardUpgradeRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for CardUpgradeRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace CardUpgradeRequest {

        /** Properties of a CardUpgradeRequest. */
        interface $Properties {

            /** CardUpgradeRequest cardUid */
            cardUid?: (number|Long|null);

            /** CardUpgradeRequest rid */
            rid?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a CardUpgradeRequest. */
        type $Shape = net.CardUpgradeRequest.$Properties;
    }

    /**
     * Properties of a CardUpgradeResponse.
     * @deprecated Use net.CardUpgradeResponse.$Properties instead.
     */
    interface ICardUpgradeResponse extends net.CardUpgradeResponse.$Properties {
    }

    /** Represents a CardUpgradeResponse. */
    class CardUpgradeResponse {

        /**
         * Constructs a new CardUpgradeResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.CardUpgradeResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** CardUpgradeResponse cardUid. */
        cardUid: (number|Long);

        /** CardUpgradeResponse level. */
        level: number;

        /** CardUpgradeResponse cost. */
        cost: (number|Long);

        /** CardUpgradeResponse nextCost. */
        nextCost: (number|Long);

        /** CardUpgradeResponse balances. */
        balances: net.BalanceItem.$Properties[];

        /** CardUpgradeResponse power. */
        power: (number|Long);

        /**
         * Creates a new CardUpgradeResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns CardUpgradeResponse instance
         */
        static create(properties: net.CardUpgradeResponse.$Shape): net.CardUpgradeResponse & net.CardUpgradeResponse.$Shape;
        static create(properties?: net.CardUpgradeResponse.$Properties): net.CardUpgradeResponse;

        /**
         * Encodes the specified CardUpgradeResponse message. Does not implicitly {@link net.CardUpgradeResponse.verify|verify} messages.
         * @param message CardUpgradeResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.CardUpgradeResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified CardUpgradeResponse message, length delimited. Does not implicitly {@link net.CardUpgradeResponse.verify|verify} messages.
         * @param message CardUpgradeResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.CardUpgradeResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a CardUpgradeResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.CardUpgradeResponse & net.CardUpgradeResponse.$Shape} CardUpgradeResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.CardUpgradeResponse & net.CardUpgradeResponse.$Shape;

        /**
         * Decodes a CardUpgradeResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.CardUpgradeResponse & net.CardUpgradeResponse.$Shape} CardUpgradeResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.CardUpgradeResponse & net.CardUpgradeResponse.$Shape;

        /**
         * Verifies a CardUpgradeResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a CardUpgradeResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns CardUpgradeResponse
         */
        static fromObject(object: { [k: string]: any }): net.CardUpgradeResponse;

        /**
         * Creates a plain object from a CardUpgradeResponse message. Also converts values to other types if specified.
         * @param message CardUpgradeResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.CardUpgradeResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this CardUpgradeResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for CardUpgradeResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace CardUpgradeResponse {

        /** Properties of a CardUpgradeResponse. */
        interface $Properties {

            /** CardUpgradeResponse cardUid */
            cardUid?: (number|Long|null);

            /** CardUpgradeResponse level */
            level?: (number|null);

            /** CardUpgradeResponse cost */
            cost?: (number|Long|null);

            /** CardUpgradeResponse nextCost */
            nextCost?: (number|Long|null);

            /** CardUpgradeResponse balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** CardUpgradeResponse power */
            power?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a CardUpgradeResponse. */
        type $Shape = net.CardUpgradeResponse.$Properties;
    }

    /** ErrorCode enum. */
    enum ErrorCode {

        /** ERR_OK value */
        ERR_OK = 0,

        /** ERR_PARAM_INVALID value */
        ERR_PARAM_INVALID = 40001,

        /** ERR_UNAUTHORIZED value */
        ERR_UNAUTHORIZED = 40100,

        /** ERR_SESSION_KICKED value */
        ERR_SESSION_KICKED = 40101,

        /** ERR_FEATURE_LOCKED value */
        ERR_FEATURE_LOCKED = 40300,

        /** ERR_NOT_FOUND value */
        ERR_NOT_FOUND = 40400,

        /** ERR_BIZ_ERROR value */
        ERR_BIZ_ERROR = 50000,

        /** ERR_NOT_MIGRATED value */
        ERR_NOT_MIGRATED = 50100,

        /** ERR_CONFIG_VERSION_MISMATCH value */
        ERR_CONFIG_VERSION_MISMATCH = 50010,

        /** ERR_CLIENT_VERSION_TOO_OLD value */
        ERR_CLIENT_VERSION_TOO_OLD = 50011,

        /** ERR_SQL_VERSION_MISMATCH value */
        ERR_SQL_VERSION_MISMATCH = 50012,

        /** ERR_INTERNAL_ERROR value */
        ERR_INTERNAL_ERROR = 99999
    }

    /**
     * Properties of a FormationSaveRequest.
     * @deprecated Use net.FormationSaveRequest.$Properties instead.
     */
    interface IFormationSaveRequest extends net.FormationSaveRequest.$Properties {
    }

    /** Represents a FormationSaveRequest. */
    class FormationSaveRequest {

        /**
         * Constructs a new FormationSaveRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.FormationSaveRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** FormationSaveRequest type. */
        type: string;

        /** FormationSaveRequest slots. */
        slots: string[];

        /** FormationSaveRequest rid. */
        rid: string;

        /**
         * Creates a new FormationSaveRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FormationSaveRequest instance
         */
        static create(properties: net.FormationSaveRequest.$Shape): net.FormationSaveRequest & net.FormationSaveRequest.$Shape;
        static create(properties?: net.FormationSaveRequest.$Properties): net.FormationSaveRequest;

        /**
         * Encodes the specified FormationSaveRequest message. Does not implicitly {@link net.FormationSaveRequest.verify|verify} messages.
         * @param message FormationSaveRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.FormationSaveRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FormationSaveRequest message, length delimited. Does not implicitly {@link net.FormationSaveRequest.verify|verify} messages.
         * @param message FormationSaveRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.FormationSaveRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FormationSaveRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.FormationSaveRequest & net.FormationSaveRequest.$Shape} FormationSaveRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.FormationSaveRequest & net.FormationSaveRequest.$Shape;

        /**
         * Decodes a FormationSaveRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.FormationSaveRequest & net.FormationSaveRequest.$Shape} FormationSaveRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.FormationSaveRequest & net.FormationSaveRequest.$Shape;

        /**
         * Verifies a FormationSaveRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FormationSaveRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FormationSaveRequest
         */
        static fromObject(object: { [k: string]: any }): net.FormationSaveRequest;

        /**
         * Creates a plain object from a FormationSaveRequest message. Also converts values to other types if specified.
         * @param message FormationSaveRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.FormationSaveRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FormationSaveRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for FormationSaveRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace FormationSaveRequest {

        /** Properties of a FormationSaveRequest. */
        interface $Properties {

            /** FormationSaveRequest type */
            type?: (string|null);

            /** FormationSaveRequest slots */
            slots?: (string[]|null);

            /** FormationSaveRequest rid */
            rid?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a FormationSaveRequest. */
        type $Shape = net.FormationSaveRequest.$Properties;
    }

    /**
     * Properties of a FormationSaveResponse.
     * @deprecated Use net.FormationSaveResponse.$Properties instead.
     */
    interface IFormationSaveResponse extends net.FormationSaveResponse.$Properties {
    }

    /** Represents a FormationSaveResponse. */
    class FormationSaveResponse {

        /**
         * Constructs a new FormationSaveResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.FormationSaveResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** FormationSaveResponse type. */
        type: string;

        /** FormationSaveResponse slots. */
        slots: string[];

        /** FormationSaveResponse power. */
        power: (number|Long);

        /**
         * Creates a new FormationSaveResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FormationSaveResponse instance
         */
        static create(properties: net.FormationSaveResponse.$Shape): net.FormationSaveResponse & net.FormationSaveResponse.$Shape;
        static create(properties?: net.FormationSaveResponse.$Properties): net.FormationSaveResponse;

        /**
         * Encodes the specified FormationSaveResponse message. Does not implicitly {@link net.FormationSaveResponse.verify|verify} messages.
         * @param message FormationSaveResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.FormationSaveResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FormationSaveResponse message, length delimited. Does not implicitly {@link net.FormationSaveResponse.verify|verify} messages.
         * @param message FormationSaveResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.FormationSaveResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FormationSaveResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.FormationSaveResponse & net.FormationSaveResponse.$Shape} FormationSaveResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.FormationSaveResponse & net.FormationSaveResponse.$Shape;

        /**
         * Decodes a FormationSaveResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.FormationSaveResponse & net.FormationSaveResponse.$Shape} FormationSaveResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.FormationSaveResponse & net.FormationSaveResponse.$Shape;

        /**
         * Verifies a FormationSaveResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FormationSaveResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FormationSaveResponse
         */
        static fromObject(object: { [k: string]: any }): net.FormationSaveResponse;

        /**
         * Creates a plain object from a FormationSaveResponse message. Also converts values to other types if specified.
         * @param message FormationSaveResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.FormationSaveResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FormationSaveResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for FormationSaveResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace FormationSaveResponse {

        /** Properties of a FormationSaveResponse. */
        interface $Properties {

            /** FormationSaveResponse type */
            type?: (string|null);

            /** FormationSaveResponse slots */
            slots?: (string[]|null);

            /** FormationSaveResponse power */
            power?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a FormationSaveResponse. */
        type $Shape = net.FormationSaveResponse.$Properties;
    }

    /**
     * Properties of a FormationLoadRequest.
     * @deprecated Use net.FormationLoadRequest.$Properties instead.
     */
    interface IFormationLoadRequest extends net.FormationLoadRequest.$Properties {
    }

    /** Represents a FormationLoadRequest. */
    class FormationLoadRequest {

        /**
         * Constructs a new FormationLoadRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.FormationLoadRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** FormationLoadRequest type. */
        type: string;

        /**
         * Creates a new FormationLoadRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FormationLoadRequest instance
         */
        static create(properties: net.FormationLoadRequest.$Shape): net.FormationLoadRequest & net.FormationLoadRequest.$Shape;
        static create(properties?: net.FormationLoadRequest.$Properties): net.FormationLoadRequest;

        /**
         * Encodes the specified FormationLoadRequest message. Does not implicitly {@link net.FormationLoadRequest.verify|verify} messages.
         * @param message FormationLoadRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.FormationLoadRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FormationLoadRequest message, length delimited. Does not implicitly {@link net.FormationLoadRequest.verify|verify} messages.
         * @param message FormationLoadRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.FormationLoadRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FormationLoadRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.FormationLoadRequest & net.FormationLoadRequest.$Shape} FormationLoadRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.FormationLoadRequest & net.FormationLoadRequest.$Shape;

        /**
         * Decodes a FormationLoadRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.FormationLoadRequest & net.FormationLoadRequest.$Shape} FormationLoadRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.FormationLoadRequest & net.FormationLoadRequest.$Shape;

        /**
         * Verifies a FormationLoadRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FormationLoadRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FormationLoadRequest
         */
        static fromObject(object: { [k: string]: any }): net.FormationLoadRequest;

        /**
         * Creates a plain object from a FormationLoadRequest message. Also converts values to other types if specified.
         * @param message FormationLoadRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.FormationLoadRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FormationLoadRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for FormationLoadRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace FormationLoadRequest {

        /** Properties of a FormationLoadRequest. */
        interface $Properties {

            /** FormationLoadRequest type */
            type?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a FormationLoadRequest. */
        type $Shape = net.FormationLoadRequest.$Properties;
    }

    /**
     * Properties of a FormationLoadResponse.
     * @deprecated Use net.FormationLoadResponse.$Properties instead.
     */
    interface IFormationLoadResponse extends net.FormationLoadResponse.$Properties {
    }

    /** Represents a FormationLoadResponse. */
    class FormationLoadResponse {

        /**
         * Constructs a new FormationLoadResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.FormationLoadResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** FormationLoadResponse type. */
        type: string;

        /** FormationLoadResponse slots. */
        slots: string[];

        /**
         * Creates a new FormationLoadResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns FormationLoadResponse instance
         */
        static create(properties: net.FormationLoadResponse.$Shape): net.FormationLoadResponse & net.FormationLoadResponse.$Shape;
        static create(properties?: net.FormationLoadResponse.$Properties): net.FormationLoadResponse;

        /**
         * Encodes the specified FormationLoadResponse message. Does not implicitly {@link net.FormationLoadResponse.verify|verify} messages.
         * @param message FormationLoadResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.FormationLoadResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified FormationLoadResponse message, length delimited. Does not implicitly {@link net.FormationLoadResponse.verify|verify} messages.
         * @param message FormationLoadResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.FormationLoadResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a FormationLoadResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.FormationLoadResponse & net.FormationLoadResponse.$Shape} FormationLoadResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.FormationLoadResponse & net.FormationLoadResponse.$Shape;

        /**
         * Decodes a FormationLoadResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.FormationLoadResponse & net.FormationLoadResponse.$Shape} FormationLoadResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.FormationLoadResponse & net.FormationLoadResponse.$Shape;

        /**
         * Verifies a FormationLoadResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a FormationLoadResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns FormationLoadResponse
         */
        static fromObject(object: { [k: string]: any }): net.FormationLoadResponse;

        /**
         * Creates a plain object from a FormationLoadResponse message. Also converts values to other types if specified.
         * @param message FormationLoadResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.FormationLoadResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this FormationLoadResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for FormationLoadResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace FormationLoadResponse {

        /** Properties of a FormationLoadResponse. */
        interface $Properties {

            /** FormationLoadResponse type */
            type?: (string|null);

            /** FormationLoadResponse slots */
            slots?: (string[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a FormationLoadResponse. */
        type $Shape = net.FormationLoadResponse.$Properties;
    }

    /**
     * Properties of a Frame.
     * @deprecated Use net.Frame.$Properties instead.
     */
    interface IFrame extends net.Frame.$Properties {
    }

    /** Represents a Frame. */
    class Frame {

        /**
         * Constructs a new Frame.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.Frame.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** Frame seq. */
        seq: number;

        /** Frame cmd. */
        cmd: number;

        /** Frame code. */
        code: number;

        /** Frame traceId. */
        traceId: string;

        /** Frame rid. */
        rid: string;

        /** Frame body. */
        body: Uint8Array;

        /**
         * Creates a new Frame instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Frame instance
         */
        static create(properties: net.Frame.$Shape): net.Frame & net.Frame.$Shape;
        static create(properties?: net.Frame.$Properties): net.Frame;

        /**
         * Encodes the specified Frame message. Does not implicitly {@link net.Frame.verify|verify} messages.
         * @param message Frame message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.Frame.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Frame message, length delimited. Does not implicitly {@link net.Frame.verify|verify} messages.
         * @param message Frame message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.Frame.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Frame message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.Frame & net.Frame.$Shape} Frame
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.Frame & net.Frame.$Shape;

        /**
         * Decodes a Frame message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.Frame & net.Frame.$Shape} Frame
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.Frame & net.Frame.$Shape;

        /**
         * Verifies a Frame message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Frame message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Frame
         */
        static fromObject(object: { [k: string]: any }): net.Frame;

        /**
         * Creates a plain object from a Frame message. Also converts values to other types if specified.
         * @param message Frame
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.Frame, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Frame to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for Frame
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace Frame {

        /** Properties of a Frame. */
        interface $Properties {

            /** Frame seq */
            seq?: (number|null);

            /** Frame cmd */
            cmd?: (number|null);

            /** Frame code */
            code?: (number|null);

            /** Frame traceId */
            traceId?: (string|null);

            /** Frame rid */
            rid?: (string|null);

            /** Frame body */
            body?: (Uint8Array|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a Frame. */
        type $Shape = net.Frame.$Properties;
    }

    /**
     * Properties of a GachaPoolItem.
     * @deprecated Use net.GachaPoolItem.$Properties instead.
     */
    interface IGachaPoolItem extends net.GachaPoolItem.$Properties {
    }

    /** Represents a GachaPoolItem. */
    class GachaPoolItem {

        /**
         * Constructs a new GachaPoolItem.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GachaPoolItem.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GachaPoolItem roleId. */
        roleId: number;

        /** GachaPoolItem rarity. */
        rarity: number;

        /** GachaPoolItem weight. */
        weight: number;

        /** GachaPoolItem percent. */
        percent: string;

        /**
         * Creates a new GachaPoolItem instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GachaPoolItem instance
         */
        static create(properties: net.GachaPoolItem.$Shape): net.GachaPoolItem & net.GachaPoolItem.$Shape;
        static create(properties?: net.GachaPoolItem.$Properties): net.GachaPoolItem;

        /**
         * Encodes the specified GachaPoolItem message. Does not implicitly {@link net.GachaPoolItem.verify|verify} messages.
         * @param message GachaPoolItem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GachaPoolItem.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GachaPoolItem message, length delimited. Does not implicitly {@link net.GachaPoolItem.verify|verify} messages.
         * @param message GachaPoolItem message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GachaPoolItem.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GachaPoolItem message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GachaPoolItem & net.GachaPoolItem.$Shape} GachaPoolItem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GachaPoolItem & net.GachaPoolItem.$Shape;

        /**
         * Decodes a GachaPoolItem message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GachaPoolItem & net.GachaPoolItem.$Shape} GachaPoolItem
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GachaPoolItem & net.GachaPoolItem.$Shape;

        /**
         * Verifies a GachaPoolItem message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GachaPoolItem message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GachaPoolItem
         */
        static fromObject(object: { [k: string]: any }): net.GachaPoolItem;

        /**
         * Creates a plain object from a GachaPoolItem message. Also converts values to other types if specified.
         * @param message GachaPoolItem
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GachaPoolItem, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GachaPoolItem to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GachaPoolItem
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GachaPoolItem {

        /** Properties of a GachaPoolItem. */
        interface $Properties {

            /** GachaPoolItem roleId */
            roleId?: (number|null);

            /** GachaPoolItem rarity */
            rarity?: (number|null);

            /** GachaPoolItem weight */
            weight?: (number|null);

            /** GachaPoolItem percent */
            percent?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GachaPoolItem. */
        type $Shape = net.GachaPoolItem.$Properties;
    }

    /**
     * Properties of a GachaPoolsRequest.
     * @deprecated Use net.GachaPoolsRequest.$Properties instead.
     */
    interface IGachaPoolsRequest extends net.GachaPoolsRequest.$Properties {
    }

    /** Represents a GachaPoolsRequest. */
    class GachaPoolsRequest {

        /**
         * Constructs a new GachaPoolsRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GachaPoolsRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new GachaPoolsRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GachaPoolsRequest instance
         */
        static create(properties: net.GachaPoolsRequest.$Shape): net.GachaPoolsRequest & net.GachaPoolsRequest.$Shape;
        static create(properties?: net.GachaPoolsRequest.$Properties): net.GachaPoolsRequest;

        /**
         * Encodes the specified GachaPoolsRequest message. Does not implicitly {@link net.GachaPoolsRequest.verify|verify} messages.
         * @param message GachaPoolsRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GachaPoolsRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GachaPoolsRequest message, length delimited. Does not implicitly {@link net.GachaPoolsRequest.verify|verify} messages.
         * @param message GachaPoolsRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GachaPoolsRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GachaPoolsRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GachaPoolsRequest & net.GachaPoolsRequest.$Shape} GachaPoolsRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GachaPoolsRequest & net.GachaPoolsRequest.$Shape;

        /**
         * Decodes a GachaPoolsRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GachaPoolsRequest & net.GachaPoolsRequest.$Shape} GachaPoolsRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GachaPoolsRequest & net.GachaPoolsRequest.$Shape;

        /**
         * Verifies a GachaPoolsRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GachaPoolsRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GachaPoolsRequest
         */
        static fromObject(object: { [k: string]: any }): net.GachaPoolsRequest;

        /**
         * Creates a plain object from a GachaPoolsRequest message. Also converts values to other types if specified.
         * @param message GachaPoolsRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GachaPoolsRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GachaPoolsRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GachaPoolsRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GachaPoolsRequest {

        /** Properties of a GachaPoolsRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GachaPoolsRequest. */
        type $Shape = net.GachaPoolsRequest.$Properties;
    }

    /**
     * Properties of a GachaPool.
     * @deprecated Use net.GachaPool.$Properties instead.
     */
    interface IGachaPool extends net.GachaPool.$Properties {
    }

    /** Represents a GachaPool. */
    class GachaPool {

        /**
         * Constructs a new GachaPool.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GachaPool.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GachaPool poolId. */
        poolId: number;

        /** GachaPool nameTerm. */
        nameTerm: number;

        /** GachaPool costKey. */
        costKey: string;

        /** GachaPool costSingle. */
        costSingle: (number|Long);

        /** GachaPool costTen. */
        costTen: (number|Long);

        /** GachaPool pityRarity. */
        pityRarity: number;

        /** GachaPool pityCount. */
        pityCount: number;

        /** GachaPool tenRarity. */
        tenRarity: number;

        /** GachaPool pityRemaining. */
        pityRemaining: number;

        /** GachaPool items. */
        items: net.GachaPoolItem.$Properties[];

        /**
         * Creates a new GachaPool instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GachaPool instance
         */
        static create(properties: net.GachaPool.$Shape): net.GachaPool & net.GachaPool.$Shape;
        static create(properties?: net.GachaPool.$Properties): net.GachaPool;

        /**
         * Encodes the specified GachaPool message. Does not implicitly {@link net.GachaPool.verify|verify} messages.
         * @param message GachaPool message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GachaPool.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GachaPool message, length delimited. Does not implicitly {@link net.GachaPool.verify|verify} messages.
         * @param message GachaPool message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GachaPool.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GachaPool message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GachaPool & net.GachaPool.$Shape} GachaPool
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GachaPool & net.GachaPool.$Shape;

        /**
         * Decodes a GachaPool message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GachaPool & net.GachaPool.$Shape} GachaPool
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GachaPool & net.GachaPool.$Shape;

        /**
         * Verifies a GachaPool message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GachaPool message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GachaPool
         */
        static fromObject(object: { [k: string]: any }): net.GachaPool;

        /**
         * Creates a plain object from a GachaPool message. Also converts values to other types if specified.
         * @param message GachaPool
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GachaPool, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GachaPool to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GachaPool
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GachaPool {

        /** Properties of a GachaPool. */
        interface $Properties {

            /** GachaPool poolId */
            poolId?: (number|null);

            /** GachaPool nameTerm */
            nameTerm?: (number|null);

            /** GachaPool costKey */
            costKey?: (string|null);

            /** GachaPool costSingle */
            costSingle?: (number|Long|null);

            /** GachaPool costTen */
            costTen?: (number|Long|null);

            /** GachaPool pityRarity */
            pityRarity?: (number|null);

            /** GachaPool pityCount */
            pityCount?: (number|null);

            /** GachaPool tenRarity */
            tenRarity?: (number|null);

            /** GachaPool pityRemaining */
            pityRemaining?: (number|null);

            /** GachaPool items */
            items?: (net.GachaPoolItem.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GachaPool. */
        type $Shape = net.GachaPool.$Properties;
    }

    /**
     * Properties of a GachaPoolsResponse.
     * @deprecated Use net.GachaPoolsResponse.$Properties instead.
     */
    interface IGachaPoolsResponse extends net.GachaPoolsResponse.$Properties {
    }

    /** Represents a GachaPoolsResponse. */
    class GachaPoolsResponse {

        /**
         * Constructs a new GachaPoolsResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GachaPoolsResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GachaPoolsResponse pools. */
        pools: net.GachaPool.$Properties[];

        /**
         * Creates a new GachaPoolsResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GachaPoolsResponse instance
         */
        static create(properties: net.GachaPoolsResponse.$Shape): net.GachaPoolsResponse & net.GachaPoolsResponse.$Shape;
        static create(properties?: net.GachaPoolsResponse.$Properties): net.GachaPoolsResponse;

        /**
         * Encodes the specified GachaPoolsResponse message. Does not implicitly {@link net.GachaPoolsResponse.verify|verify} messages.
         * @param message GachaPoolsResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GachaPoolsResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GachaPoolsResponse message, length delimited. Does not implicitly {@link net.GachaPoolsResponse.verify|verify} messages.
         * @param message GachaPoolsResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GachaPoolsResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GachaPoolsResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GachaPoolsResponse & net.GachaPoolsResponse.$Shape} GachaPoolsResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GachaPoolsResponse & net.GachaPoolsResponse.$Shape;

        /**
         * Decodes a GachaPoolsResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GachaPoolsResponse & net.GachaPoolsResponse.$Shape} GachaPoolsResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GachaPoolsResponse & net.GachaPoolsResponse.$Shape;

        /**
         * Verifies a GachaPoolsResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GachaPoolsResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GachaPoolsResponse
         */
        static fromObject(object: { [k: string]: any }): net.GachaPoolsResponse;

        /**
         * Creates a plain object from a GachaPoolsResponse message. Also converts values to other types if specified.
         * @param message GachaPoolsResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GachaPoolsResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GachaPoolsResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GachaPoolsResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GachaPoolsResponse {

        /** Properties of a GachaPoolsResponse. */
        interface $Properties {

            /** GachaPoolsResponse pools */
            pools?: (net.GachaPool.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GachaPoolsResponse. */
        type $Shape = net.GachaPoolsResponse.$Properties;
    }

    /**
     * Properties of a GachaDrawRequest.
     * @deprecated Use net.GachaDrawRequest.$Properties instead.
     */
    interface IGachaDrawRequest extends net.GachaDrawRequest.$Properties {
    }

    /** Represents a GachaDrawRequest. */
    class GachaDrawRequest {

        /**
         * Constructs a new GachaDrawRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GachaDrawRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GachaDrawRequest poolId. */
        poolId: number;

        /** GachaDrawRequest count. */
        count: number;

        /** GachaDrawRequest rid. */
        rid: string;

        /**
         * Creates a new GachaDrawRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GachaDrawRequest instance
         */
        static create(properties: net.GachaDrawRequest.$Shape): net.GachaDrawRequest & net.GachaDrawRequest.$Shape;
        static create(properties?: net.GachaDrawRequest.$Properties): net.GachaDrawRequest;

        /**
         * Encodes the specified GachaDrawRequest message. Does not implicitly {@link net.GachaDrawRequest.verify|verify} messages.
         * @param message GachaDrawRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GachaDrawRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GachaDrawRequest message, length delimited. Does not implicitly {@link net.GachaDrawRequest.verify|verify} messages.
         * @param message GachaDrawRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GachaDrawRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GachaDrawRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GachaDrawRequest & net.GachaDrawRequest.$Shape} GachaDrawRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GachaDrawRequest & net.GachaDrawRequest.$Shape;

        /**
         * Decodes a GachaDrawRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GachaDrawRequest & net.GachaDrawRequest.$Shape} GachaDrawRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GachaDrawRequest & net.GachaDrawRequest.$Shape;

        /**
         * Verifies a GachaDrawRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GachaDrawRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GachaDrawRequest
         */
        static fromObject(object: { [k: string]: any }): net.GachaDrawRequest;

        /**
         * Creates a plain object from a GachaDrawRequest message. Also converts values to other types if specified.
         * @param message GachaDrawRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GachaDrawRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GachaDrawRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GachaDrawRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GachaDrawRequest {

        /** Properties of a GachaDrawRequest. */
        interface $Properties {

            /** GachaDrawRequest poolId */
            poolId?: (number|null);

            /** GachaDrawRequest count */
            count?: (number|null);

            /** GachaDrawRequest rid */
            rid?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GachaDrawRequest. */
        type $Shape = net.GachaDrawRequest.$Properties;
    }

    /**
     * Properties of a GachaResult.
     * @deprecated Use net.GachaResult.$Properties instead.
     */
    interface IGachaResult extends net.GachaResult.$Properties {
    }

    /** Represents a GachaResult. */
    class GachaResult {

        /**
         * Constructs a new GachaResult.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GachaResult.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GachaResult roleId. */
        roleId: number;

        /** GachaResult rarity. */
        rarity: number;

        /** GachaResult cardUid. */
        cardUid: (number|Long);

        /** GachaResult guarantee. */
        guarantee: string;

        /**
         * Creates a new GachaResult instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GachaResult instance
         */
        static create(properties: net.GachaResult.$Shape): net.GachaResult & net.GachaResult.$Shape;
        static create(properties?: net.GachaResult.$Properties): net.GachaResult;

        /**
         * Encodes the specified GachaResult message. Does not implicitly {@link net.GachaResult.verify|verify} messages.
         * @param message GachaResult message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GachaResult.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GachaResult message, length delimited. Does not implicitly {@link net.GachaResult.verify|verify} messages.
         * @param message GachaResult message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GachaResult.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GachaResult message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GachaResult & net.GachaResult.$Shape} GachaResult
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GachaResult & net.GachaResult.$Shape;

        /**
         * Decodes a GachaResult message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GachaResult & net.GachaResult.$Shape} GachaResult
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GachaResult & net.GachaResult.$Shape;

        /**
         * Verifies a GachaResult message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GachaResult message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GachaResult
         */
        static fromObject(object: { [k: string]: any }): net.GachaResult;

        /**
         * Creates a plain object from a GachaResult message. Also converts values to other types if specified.
         * @param message GachaResult
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GachaResult, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GachaResult to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GachaResult
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GachaResult {

        /** Properties of a GachaResult. */
        interface $Properties {

            /** GachaResult roleId */
            roleId?: (number|null);

            /** GachaResult rarity */
            rarity?: (number|null);

            /** GachaResult cardUid */
            cardUid?: (number|Long|null);

            /** GachaResult guarantee */
            guarantee?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GachaResult. */
        type $Shape = net.GachaResult.$Properties;
    }

    /**
     * Properties of a GachaDrawResponse.
     * @deprecated Use net.GachaDrawResponse.$Properties instead.
     */
    interface IGachaDrawResponse extends net.GachaDrawResponse.$Properties {
    }

    /** Represents a GachaDrawResponse. */
    class GachaDrawResponse {

        /**
         * Constructs a new GachaDrawResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GachaDrawResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GachaDrawResponse poolId. */
        poolId: number;

        /** GachaDrawResponse results. */
        results: net.GachaResult.$Properties[];

        /** GachaDrawResponse balances. */
        balances: net.BalanceItem.$Properties[];

        /** GachaDrawResponse pityCounter. */
        pityCounter: number;

        /** GachaDrawResponse pityRemaining. */
        pityRemaining: number;

        /**
         * Creates a new GachaDrawResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GachaDrawResponse instance
         */
        static create(properties: net.GachaDrawResponse.$Shape): net.GachaDrawResponse & net.GachaDrawResponse.$Shape;
        static create(properties?: net.GachaDrawResponse.$Properties): net.GachaDrawResponse;

        /**
         * Encodes the specified GachaDrawResponse message. Does not implicitly {@link net.GachaDrawResponse.verify|verify} messages.
         * @param message GachaDrawResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GachaDrawResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GachaDrawResponse message, length delimited. Does not implicitly {@link net.GachaDrawResponse.verify|verify} messages.
         * @param message GachaDrawResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GachaDrawResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GachaDrawResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GachaDrawResponse & net.GachaDrawResponse.$Shape} GachaDrawResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GachaDrawResponse & net.GachaDrawResponse.$Shape;

        /**
         * Decodes a GachaDrawResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GachaDrawResponse & net.GachaDrawResponse.$Shape} GachaDrawResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GachaDrawResponse & net.GachaDrawResponse.$Shape;

        /**
         * Verifies a GachaDrawResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GachaDrawResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GachaDrawResponse
         */
        static fromObject(object: { [k: string]: any }): net.GachaDrawResponse;

        /**
         * Creates a plain object from a GachaDrawResponse message. Also converts values to other types if specified.
         * @param message GachaDrawResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GachaDrawResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GachaDrawResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GachaDrawResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GachaDrawResponse {

        /** Properties of a GachaDrawResponse. */
        interface $Properties {

            /** GachaDrawResponse poolId */
            poolId?: (number|null);

            /** GachaDrawResponse results */
            results?: (net.GachaResult.$Properties[]|null);

            /** GachaDrawResponse balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** GachaDrawResponse pityCounter */
            pityCounter?: (number|null);

            /** GachaDrawResponse pityRemaining */
            pityRemaining?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GachaDrawResponse. */
        type $Shape = net.GachaDrawResponse.$Properties;
    }

    /**
     * Properties of a GuideFeature.
     * @deprecated Use net.GuideFeature.$Properties instead.
     */
    interface IGuideFeature extends net.GuideFeature.$Properties {
    }

    /** Represents a GuideFeature. */
    class GuideFeature {

        /**
         * Constructs a new GuideFeature.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GuideFeature.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GuideFeature guideId. */
        guideId: number;

        /** GuideFeature feature. */
        feature: string;

        /** GuideFeature open. */
        open: boolean;

        /** GuideFeature stageId. */
        stageId: number;

        /** GuideFeature nameTerm. */
        nameTerm: number;

        /** GuideFeature descTerm. */
        descTerm: number;

        /** GuideFeature tab. */
        tab: string;

        /** GuideFeature acked. */
        acked: boolean;

        /**
         * Creates a new GuideFeature instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GuideFeature instance
         */
        static create(properties: net.GuideFeature.$Shape): net.GuideFeature & net.GuideFeature.$Shape;
        static create(properties?: net.GuideFeature.$Properties): net.GuideFeature;

        /**
         * Encodes the specified GuideFeature message. Does not implicitly {@link net.GuideFeature.verify|verify} messages.
         * @param message GuideFeature message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GuideFeature.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GuideFeature message, length delimited. Does not implicitly {@link net.GuideFeature.verify|verify} messages.
         * @param message GuideFeature message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GuideFeature.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GuideFeature message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GuideFeature & net.GuideFeature.$Shape} GuideFeature
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GuideFeature & net.GuideFeature.$Shape;

        /**
         * Decodes a GuideFeature message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GuideFeature & net.GuideFeature.$Shape} GuideFeature
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GuideFeature & net.GuideFeature.$Shape;

        /**
         * Verifies a GuideFeature message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GuideFeature message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GuideFeature
         */
        static fromObject(object: { [k: string]: any }): net.GuideFeature;

        /**
         * Creates a plain object from a GuideFeature message. Also converts values to other types if specified.
         * @param message GuideFeature
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GuideFeature, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GuideFeature to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GuideFeature
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GuideFeature {

        /** Properties of a GuideFeature. */
        interface $Properties {

            /** GuideFeature guideId */
            guideId?: (number|null);

            /** GuideFeature feature */
            feature?: (string|null);

            /** GuideFeature open */
            open?: (boolean|null);

            /** GuideFeature stageId */
            stageId?: (number|null);

            /** GuideFeature nameTerm */
            nameTerm?: (number|null);

            /** GuideFeature descTerm */
            descTerm?: (number|null);

            /** GuideFeature tab */
            tab?: (string|null);

            /** GuideFeature acked */
            acked?: (boolean|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GuideFeature. */
        type $Shape = net.GuideFeature.$Properties;
    }

    /**
     * Properties of a GuideStateRequest.
     * @deprecated Use net.GuideStateRequest.$Properties instead.
     */
    interface IGuideStateRequest extends net.GuideStateRequest.$Properties {
    }

    /** Represents a GuideStateRequest. */
    class GuideStateRequest {

        /**
         * Constructs a new GuideStateRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GuideStateRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new GuideStateRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GuideStateRequest instance
         */
        static create(properties: net.GuideStateRequest.$Shape): net.GuideStateRequest & net.GuideStateRequest.$Shape;
        static create(properties?: net.GuideStateRequest.$Properties): net.GuideStateRequest;

        /**
         * Encodes the specified GuideStateRequest message. Does not implicitly {@link net.GuideStateRequest.verify|verify} messages.
         * @param message GuideStateRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GuideStateRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GuideStateRequest message, length delimited. Does not implicitly {@link net.GuideStateRequest.verify|verify} messages.
         * @param message GuideStateRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GuideStateRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GuideStateRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GuideStateRequest & net.GuideStateRequest.$Shape} GuideStateRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GuideStateRequest & net.GuideStateRequest.$Shape;

        /**
         * Decodes a GuideStateRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GuideStateRequest & net.GuideStateRequest.$Shape} GuideStateRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GuideStateRequest & net.GuideStateRequest.$Shape;

        /**
         * Verifies a GuideStateRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GuideStateRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GuideStateRequest
         */
        static fromObject(object: { [k: string]: any }): net.GuideStateRequest;

        /**
         * Creates a plain object from a GuideStateRequest message. Also converts values to other types if specified.
         * @param message GuideStateRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GuideStateRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GuideStateRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GuideStateRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GuideStateRequest {

        /** Properties of a GuideStateRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GuideStateRequest. */
        type $Shape = net.GuideStateRequest.$Properties;
    }

    /**
     * Properties of a GuideStateResponse.
     * @deprecated Use net.GuideStateResponse.$Properties instead.
     */
    interface IGuideStateResponse extends net.GuideStateResponse.$Properties {
    }

    /** Represents a GuideStateResponse. */
    class GuideStateResponse {

        /**
         * Constructs a new GuideStateResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GuideStateResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GuideStateResponse features. */
        features: net.GuideFeature.$Properties[];

        /** GuideStateResponse pending. */
        pending: net.GuideFeature.$Properties[];

        /**
         * Creates a new GuideStateResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GuideStateResponse instance
         */
        static create(properties: net.GuideStateResponse.$Shape): net.GuideStateResponse & net.GuideStateResponse.$Shape;
        static create(properties?: net.GuideStateResponse.$Properties): net.GuideStateResponse;

        /**
         * Encodes the specified GuideStateResponse message. Does not implicitly {@link net.GuideStateResponse.verify|verify} messages.
         * @param message GuideStateResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GuideStateResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GuideStateResponse message, length delimited. Does not implicitly {@link net.GuideStateResponse.verify|verify} messages.
         * @param message GuideStateResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GuideStateResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GuideStateResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GuideStateResponse & net.GuideStateResponse.$Shape} GuideStateResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GuideStateResponse & net.GuideStateResponse.$Shape;

        /**
         * Decodes a GuideStateResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GuideStateResponse & net.GuideStateResponse.$Shape} GuideStateResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GuideStateResponse & net.GuideStateResponse.$Shape;

        /**
         * Verifies a GuideStateResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GuideStateResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GuideStateResponse
         */
        static fromObject(object: { [k: string]: any }): net.GuideStateResponse;

        /**
         * Creates a plain object from a GuideStateResponse message. Also converts values to other types if specified.
         * @param message GuideStateResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GuideStateResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GuideStateResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GuideStateResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GuideStateResponse {

        /** Properties of a GuideStateResponse. */
        interface $Properties {

            /** GuideStateResponse features */
            features?: (net.GuideFeature.$Properties[]|null);

            /** GuideStateResponse pending */
            pending?: (net.GuideFeature.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GuideStateResponse. */
        type $Shape = net.GuideStateResponse.$Properties;
    }

    /**
     * Properties of a GuideStepRequest.
     * @deprecated Use net.GuideStepRequest.$Properties instead.
     */
    interface IGuideStepRequest extends net.GuideStepRequest.$Properties {
    }

    /** Represents a GuideStepRequest. */
    class GuideStepRequest {

        /**
         * Constructs a new GuideStepRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GuideStepRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GuideStepRequest guideId. */
        guideId: number;

        /** GuideStepRequest rid. */
        rid: string;

        /**
         * Creates a new GuideStepRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GuideStepRequest instance
         */
        static create(properties: net.GuideStepRequest.$Shape): net.GuideStepRequest & net.GuideStepRequest.$Shape;
        static create(properties?: net.GuideStepRequest.$Properties): net.GuideStepRequest;

        /**
         * Encodes the specified GuideStepRequest message. Does not implicitly {@link net.GuideStepRequest.verify|verify} messages.
         * @param message GuideStepRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GuideStepRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GuideStepRequest message, length delimited. Does not implicitly {@link net.GuideStepRequest.verify|verify} messages.
         * @param message GuideStepRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GuideStepRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GuideStepRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GuideStepRequest & net.GuideStepRequest.$Shape} GuideStepRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GuideStepRequest & net.GuideStepRequest.$Shape;

        /**
         * Decodes a GuideStepRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GuideStepRequest & net.GuideStepRequest.$Shape} GuideStepRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GuideStepRequest & net.GuideStepRequest.$Shape;

        /**
         * Verifies a GuideStepRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GuideStepRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GuideStepRequest
         */
        static fromObject(object: { [k: string]: any }): net.GuideStepRequest;

        /**
         * Creates a plain object from a GuideStepRequest message. Also converts values to other types if specified.
         * @param message GuideStepRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GuideStepRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GuideStepRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GuideStepRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GuideStepRequest {

        /** Properties of a GuideStepRequest. */
        interface $Properties {

            /** GuideStepRequest guideId */
            guideId?: (number|null);

            /** GuideStepRequest rid */
            rid?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GuideStepRequest. */
        type $Shape = net.GuideStepRequest.$Properties;
    }

    /**
     * Properties of a GuideStepResponse.
     * @deprecated Use net.GuideStepResponse.$Properties instead.
     */
    interface IGuideStepResponse extends net.GuideStepResponse.$Properties {
    }

    /** Represents a GuideStepResponse. */
    class GuideStepResponse {

        /**
         * Constructs a new GuideStepResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.GuideStepResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** GuideStepResponse features. */
        features: net.GuideFeature.$Properties[];

        /** GuideStepResponse pending. */
        pending: net.GuideFeature.$Properties[];

        /**
         * Creates a new GuideStepResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns GuideStepResponse instance
         */
        static create(properties: net.GuideStepResponse.$Shape): net.GuideStepResponse & net.GuideStepResponse.$Shape;
        static create(properties?: net.GuideStepResponse.$Properties): net.GuideStepResponse;

        /**
         * Encodes the specified GuideStepResponse message. Does not implicitly {@link net.GuideStepResponse.verify|verify} messages.
         * @param message GuideStepResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.GuideStepResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified GuideStepResponse message, length delimited. Does not implicitly {@link net.GuideStepResponse.verify|verify} messages.
         * @param message GuideStepResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.GuideStepResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a GuideStepResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.GuideStepResponse & net.GuideStepResponse.$Shape} GuideStepResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.GuideStepResponse & net.GuideStepResponse.$Shape;

        /**
         * Decodes a GuideStepResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.GuideStepResponse & net.GuideStepResponse.$Shape} GuideStepResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.GuideStepResponse & net.GuideStepResponse.$Shape;

        /**
         * Verifies a GuideStepResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a GuideStepResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns GuideStepResponse
         */
        static fromObject(object: { [k: string]: any }): net.GuideStepResponse;

        /**
         * Creates a plain object from a GuideStepResponse message. Also converts values to other types if specified.
         * @param message GuideStepResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.GuideStepResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this GuideStepResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for GuideStepResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace GuideStepResponse {

        /** Properties of a GuideStepResponse. */
        interface $Properties {

            /** GuideStepResponse features */
            features?: (net.GuideFeature.$Properties[]|null);

            /** GuideStepResponse pending */
            pending?: (net.GuideFeature.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a GuideStepResponse. */
        type $Shape = net.GuideStepResponse.$Properties;
    }

    /**
     * Properties of an IdleRewardRow.
     * @deprecated Use net.IdleRewardRow.$Properties instead.
     */
    interface IIdleRewardRow extends net.IdleRewardRow.$Properties {
    }

    /** Represents an IdleRewardRow. */
    class IdleRewardRow {

        /**
         * Constructs a new IdleRewardRow.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.IdleRewardRow.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** IdleRewardRow itemKey. */
        itemKey: string;

        /** IdleRewardRow amount. */
        amount: (number|Long);

        /**
         * Creates a new IdleRewardRow instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IdleRewardRow instance
         */
        static create(properties: net.IdleRewardRow.$Shape): net.IdleRewardRow & net.IdleRewardRow.$Shape;
        static create(properties?: net.IdleRewardRow.$Properties): net.IdleRewardRow;

        /**
         * Encodes the specified IdleRewardRow message. Does not implicitly {@link net.IdleRewardRow.verify|verify} messages.
         * @param message IdleRewardRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.IdleRewardRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IdleRewardRow message, length delimited. Does not implicitly {@link net.IdleRewardRow.verify|verify} messages.
         * @param message IdleRewardRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.IdleRewardRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IdleRewardRow message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.IdleRewardRow & net.IdleRewardRow.$Shape} IdleRewardRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.IdleRewardRow & net.IdleRewardRow.$Shape;

        /**
         * Decodes an IdleRewardRow message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.IdleRewardRow & net.IdleRewardRow.$Shape} IdleRewardRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.IdleRewardRow & net.IdleRewardRow.$Shape;

        /**
         * Verifies an IdleRewardRow message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IdleRewardRow message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IdleRewardRow
         */
        static fromObject(object: { [k: string]: any }): net.IdleRewardRow;

        /**
         * Creates a plain object from an IdleRewardRow message. Also converts values to other types if specified.
         * @param message IdleRewardRow
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.IdleRewardRow, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IdleRewardRow to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for IdleRewardRow
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace IdleRewardRow {

        /** Properties of an IdleRewardRow. */
        interface $Properties {

            /** IdleRewardRow itemKey */
            itemKey?: (string|null);

            /** IdleRewardRow amount */
            amount?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an IdleRewardRow. */
        type $Shape = net.IdleRewardRow.$Properties;
    }

    /**
     * Properties of an IdleInfoRequest.
     * @deprecated Use net.IdleInfoRequest.$Properties instead.
     */
    interface IIdleInfoRequest extends net.IdleInfoRequest.$Properties {
    }

    /** Represents an IdleInfoRequest. */
    class IdleInfoRequest {

        /**
         * Constructs a new IdleInfoRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.IdleInfoRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new IdleInfoRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IdleInfoRequest instance
         */
        static create(properties: net.IdleInfoRequest.$Shape): net.IdleInfoRequest & net.IdleInfoRequest.$Shape;
        static create(properties?: net.IdleInfoRequest.$Properties): net.IdleInfoRequest;

        /**
         * Encodes the specified IdleInfoRequest message. Does not implicitly {@link net.IdleInfoRequest.verify|verify} messages.
         * @param message IdleInfoRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.IdleInfoRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IdleInfoRequest message, length delimited. Does not implicitly {@link net.IdleInfoRequest.verify|verify} messages.
         * @param message IdleInfoRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.IdleInfoRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IdleInfoRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.IdleInfoRequest & net.IdleInfoRequest.$Shape} IdleInfoRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.IdleInfoRequest & net.IdleInfoRequest.$Shape;

        /**
         * Decodes an IdleInfoRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.IdleInfoRequest & net.IdleInfoRequest.$Shape} IdleInfoRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.IdleInfoRequest & net.IdleInfoRequest.$Shape;

        /**
         * Verifies an IdleInfoRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IdleInfoRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IdleInfoRequest
         */
        static fromObject(object: { [k: string]: any }): net.IdleInfoRequest;

        /**
         * Creates a plain object from an IdleInfoRequest message. Also converts values to other types if specified.
         * @param message IdleInfoRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.IdleInfoRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IdleInfoRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for IdleInfoRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace IdleInfoRequest {

        /** Properties of an IdleInfoRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an IdleInfoRequest. */
        type $Shape = net.IdleInfoRequest.$Properties;
    }

    /**
     * Properties of an IdleInfoResponse.
     * @deprecated Use net.IdleInfoResponse.$Properties instead.
     */
    interface IIdleInfoResponse extends net.IdleInfoResponse.$Properties {
    }

    /** Represents an IdleInfoResponse. */
    class IdleInfoResponse {

        /**
         * Constructs a new IdleInfoResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.IdleInfoResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** IdleInfoResponse stamina. */
        stamina: (number|Long);

        /** IdleInfoResponse maxStamina. */
        maxStamina: (number|Long);

        /** IdleInfoResponse nextInSeconds. */
        nextInSeconds: (number|Long);

        /** IdleInfoResponse rateStageId. */
        rateStageId: number;

        /** IdleInfoResponse perHour. */
        perHour: net.IdleRewardRow.$Properties[];

        /** IdleInfoResponse elapsedSeconds. */
        elapsedSeconds: (number|Long);

        /** IdleInfoResponse capSeconds. */
        capSeconds: (number|Long);

        /** IdleInfoResponse pending. */
        pending: net.IdleRewardRow.$Properties[];

        /** IdleInfoResponse quickHours. */
        quickHours: (number|Long);

        /** IdleInfoResponse quickFreeLeft. */
        quickFreeLeft: number;

        /** IdleInfoResponse quickPaidLeft. */
        quickPaidLeft: number;

        /** IdleInfoResponse quickCoinCost. */
        quickCoinCost: (number|Long);

        /**
         * Creates a new IdleInfoResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IdleInfoResponse instance
         */
        static create(properties: net.IdleInfoResponse.$Shape): net.IdleInfoResponse & net.IdleInfoResponse.$Shape;
        static create(properties?: net.IdleInfoResponse.$Properties): net.IdleInfoResponse;

        /**
         * Encodes the specified IdleInfoResponse message. Does not implicitly {@link net.IdleInfoResponse.verify|verify} messages.
         * @param message IdleInfoResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.IdleInfoResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IdleInfoResponse message, length delimited. Does not implicitly {@link net.IdleInfoResponse.verify|verify} messages.
         * @param message IdleInfoResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.IdleInfoResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IdleInfoResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.IdleInfoResponse & net.IdleInfoResponse.$Shape} IdleInfoResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.IdleInfoResponse & net.IdleInfoResponse.$Shape;

        /**
         * Decodes an IdleInfoResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.IdleInfoResponse & net.IdleInfoResponse.$Shape} IdleInfoResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.IdleInfoResponse & net.IdleInfoResponse.$Shape;

        /**
         * Verifies an IdleInfoResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IdleInfoResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IdleInfoResponse
         */
        static fromObject(object: { [k: string]: any }): net.IdleInfoResponse;

        /**
         * Creates a plain object from an IdleInfoResponse message. Also converts values to other types if specified.
         * @param message IdleInfoResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.IdleInfoResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IdleInfoResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for IdleInfoResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace IdleInfoResponse {

        /** Properties of an IdleInfoResponse. */
        interface $Properties {

            /** IdleInfoResponse stamina */
            stamina?: (number|Long|null);

            /** IdleInfoResponse maxStamina */
            maxStamina?: (number|Long|null);

            /** IdleInfoResponse nextInSeconds */
            nextInSeconds?: (number|Long|null);

            /** IdleInfoResponse rateStageId */
            rateStageId?: (number|null);

            /** IdleInfoResponse perHour */
            perHour?: (net.IdleRewardRow.$Properties[]|null);

            /** IdleInfoResponse elapsedSeconds */
            elapsedSeconds?: (number|Long|null);

            /** IdleInfoResponse capSeconds */
            capSeconds?: (number|Long|null);

            /** IdleInfoResponse pending */
            pending?: (net.IdleRewardRow.$Properties[]|null);

            /** IdleInfoResponse quickHours */
            quickHours?: (number|Long|null);

            /** IdleInfoResponse quickFreeLeft */
            quickFreeLeft?: (number|null);

            /** IdleInfoResponse quickPaidLeft */
            quickPaidLeft?: (number|null);

            /** IdleInfoResponse quickCoinCost */
            quickCoinCost?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an IdleInfoResponse. */
        type $Shape = net.IdleInfoResponse.$Properties;
    }

    /**
     * Properties of an IdleClaimRequest.
     * @deprecated Use net.IdleClaimRequest.$Properties instead.
     */
    interface IIdleClaimRequest extends net.IdleClaimRequest.$Properties {
    }

    /** Represents an IdleClaimRequest. */
    class IdleClaimRequest {

        /**
         * Constructs a new IdleClaimRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.IdleClaimRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** IdleClaimRequest rid. */
        rid: string;

        /**
         * Creates a new IdleClaimRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IdleClaimRequest instance
         */
        static create(properties: net.IdleClaimRequest.$Shape): net.IdleClaimRequest & net.IdleClaimRequest.$Shape;
        static create(properties?: net.IdleClaimRequest.$Properties): net.IdleClaimRequest;

        /**
         * Encodes the specified IdleClaimRequest message. Does not implicitly {@link net.IdleClaimRequest.verify|verify} messages.
         * @param message IdleClaimRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.IdleClaimRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IdleClaimRequest message, length delimited. Does not implicitly {@link net.IdleClaimRequest.verify|verify} messages.
         * @param message IdleClaimRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.IdleClaimRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IdleClaimRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.IdleClaimRequest & net.IdleClaimRequest.$Shape} IdleClaimRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.IdleClaimRequest & net.IdleClaimRequest.$Shape;

        /**
         * Decodes an IdleClaimRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.IdleClaimRequest & net.IdleClaimRequest.$Shape} IdleClaimRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.IdleClaimRequest & net.IdleClaimRequest.$Shape;

        /**
         * Verifies an IdleClaimRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IdleClaimRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IdleClaimRequest
         */
        static fromObject(object: { [k: string]: any }): net.IdleClaimRequest;

        /**
         * Creates a plain object from an IdleClaimRequest message. Also converts values to other types if specified.
         * @param message IdleClaimRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.IdleClaimRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IdleClaimRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for IdleClaimRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace IdleClaimRequest {

        /** Properties of an IdleClaimRequest. */
        interface $Properties {

            /** IdleClaimRequest rid */
            rid?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an IdleClaimRequest. */
        type $Shape = net.IdleClaimRequest.$Properties;
    }

    /**
     * Properties of an IdleClaimResponse.
     * @deprecated Use net.IdleClaimResponse.$Properties instead.
     */
    interface IIdleClaimResponse extends net.IdleClaimResponse.$Properties {
    }

    /** Represents an IdleClaimResponse. */
    class IdleClaimResponse {

        /**
         * Constructs a new IdleClaimResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.IdleClaimResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** IdleClaimResponse free. */
        free: boolean;

        /** IdleClaimResponse seconds. */
        seconds: (number|Long);

        /** IdleClaimResponse rewards. */
        rewards: net.RewardItem.$Properties[];

        /** IdleClaimResponse balances. */
        balances: net.BalanceItem.$Properties[];

        /**
         * Creates a new IdleClaimResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IdleClaimResponse instance
         */
        static create(properties: net.IdleClaimResponse.$Shape): net.IdleClaimResponse & net.IdleClaimResponse.$Shape;
        static create(properties?: net.IdleClaimResponse.$Properties): net.IdleClaimResponse;

        /**
         * Encodes the specified IdleClaimResponse message. Does not implicitly {@link net.IdleClaimResponse.verify|verify} messages.
         * @param message IdleClaimResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.IdleClaimResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IdleClaimResponse message, length delimited. Does not implicitly {@link net.IdleClaimResponse.verify|verify} messages.
         * @param message IdleClaimResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.IdleClaimResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IdleClaimResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.IdleClaimResponse & net.IdleClaimResponse.$Shape} IdleClaimResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.IdleClaimResponse & net.IdleClaimResponse.$Shape;

        /**
         * Decodes an IdleClaimResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.IdleClaimResponse & net.IdleClaimResponse.$Shape} IdleClaimResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.IdleClaimResponse & net.IdleClaimResponse.$Shape;

        /**
         * Verifies an IdleClaimResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IdleClaimResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IdleClaimResponse
         */
        static fromObject(object: { [k: string]: any }): net.IdleClaimResponse;

        /**
         * Creates a plain object from an IdleClaimResponse message. Also converts values to other types if specified.
         * @param message IdleClaimResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.IdleClaimResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IdleClaimResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for IdleClaimResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace IdleClaimResponse {

        /** Properties of an IdleClaimResponse. */
        interface $Properties {

            /** IdleClaimResponse free */
            free?: (boolean|null);

            /** IdleClaimResponse seconds */
            seconds?: (number|Long|null);

            /** IdleClaimResponse rewards */
            rewards?: (net.RewardItem.$Properties[]|null);

            /** IdleClaimResponse balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an IdleClaimResponse. */
        type $Shape = net.IdleClaimResponse.$Properties;
    }

    /**
     * Properties of an IdleQuickRequest.
     * @deprecated Use net.IdleQuickRequest.$Properties instead.
     */
    interface IIdleQuickRequest extends net.IdleQuickRequest.$Properties {
    }

    /** Represents an IdleQuickRequest. */
    class IdleQuickRequest {

        /**
         * Constructs a new IdleQuickRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.IdleQuickRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** IdleQuickRequest rid. */
        rid: string;

        /**
         * Creates a new IdleQuickRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IdleQuickRequest instance
         */
        static create(properties: net.IdleQuickRequest.$Shape): net.IdleQuickRequest & net.IdleQuickRequest.$Shape;
        static create(properties?: net.IdleQuickRequest.$Properties): net.IdleQuickRequest;

        /**
         * Encodes the specified IdleQuickRequest message. Does not implicitly {@link net.IdleQuickRequest.verify|verify} messages.
         * @param message IdleQuickRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.IdleQuickRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IdleQuickRequest message, length delimited. Does not implicitly {@link net.IdleQuickRequest.verify|verify} messages.
         * @param message IdleQuickRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.IdleQuickRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IdleQuickRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.IdleQuickRequest & net.IdleQuickRequest.$Shape} IdleQuickRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.IdleQuickRequest & net.IdleQuickRequest.$Shape;

        /**
         * Decodes an IdleQuickRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.IdleQuickRequest & net.IdleQuickRequest.$Shape} IdleQuickRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.IdleQuickRequest & net.IdleQuickRequest.$Shape;

        /**
         * Verifies an IdleQuickRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IdleQuickRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IdleQuickRequest
         */
        static fromObject(object: { [k: string]: any }): net.IdleQuickRequest;

        /**
         * Creates a plain object from an IdleQuickRequest message. Also converts values to other types if specified.
         * @param message IdleQuickRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.IdleQuickRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IdleQuickRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for IdleQuickRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace IdleQuickRequest {

        /** Properties of an IdleQuickRequest. */
        interface $Properties {

            /** IdleQuickRequest rid */
            rid?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an IdleQuickRequest. */
        type $Shape = net.IdleQuickRequest.$Properties;
    }

    /**
     * Properties of an IdleQuickResponse.
     * @deprecated Use net.IdleQuickResponse.$Properties instead.
     */
    interface IIdleQuickResponse extends net.IdleQuickResponse.$Properties {
    }

    /** Represents an IdleQuickResponse. */
    class IdleQuickResponse {

        /**
         * Constructs a new IdleQuickResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.IdleQuickResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** IdleQuickResponse free. */
        free: boolean;

        /** IdleQuickResponse seconds. */
        seconds: (number|Long);

        /** IdleQuickResponse rewards. */
        rewards: net.RewardItem.$Properties[];

        /** IdleQuickResponse balances. */
        balances: net.BalanceItem.$Properties[];

        /**
         * Creates a new IdleQuickResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns IdleQuickResponse instance
         */
        static create(properties: net.IdleQuickResponse.$Shape): net.IdleQuickResponse & net.IdleQuickResponse.$Shape;
        static create(properties?: net.IdleQuickResponse.$Properties): net.IdleQuickResponse;

        /**
         * Encodes the specified IdleQuickResponse message. Does not implicitly {@link net.IdleQuickResponse.verify|verify} messages.
         * @param message IdleQuickResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.IdleQuickResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified IdleQuickResponse message, length delimited. Does not implicitly {@link net.IdleQuickResponse.verify|verify} messages.
         * @param message IdleQuickResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.IdleQuickResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes an IdleQuickResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.IdleQuickResponse & net.IdleQuickResponse.$Shape} IdleQuickResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.IdleQuickResponse & net.IdleQuickResponse.$Shape;

        /**
         * Decodes an IdleQuickResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.IdleQuickResponse & net.IdleQuickResponse.$Shape} IdleQuickResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.IdleQuickResponse & net.IdleQuickResponse.$Shape;

        /**
         * Verifies an IdleQuickResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates an IdleQuickResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns IdleQuickResponse
         */
        static fromObject(object: { [k: string]: any }): net.IdleQuickResponse;

        /**
         * Creates a plain object from an IdleQuickResponse message. Also converts values to other types if specified.
         * @param message IdleQuickResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.IdleQuickResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this IdleQuickResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for IdleQuickResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace IdleQuickResponse {

        /** Properties of an IdleQuickResponse. */
        interface $Properties {

            /** IdleQuickResponse free */
            free?: (boolean|null);

            /** IdleQuickResponse seconds */
            seconds?: (number|Long|null);

            /** IdleQuickResponse rewards */
            rewards?: (net.RewardItem.$Properties[]|null);

            /** IdleQuickResponse balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of an IdleQuickResponse. */
        type $Shape = net.IdleQuickResponse.$Properties;
    }

    /**
     * Properties of a VersionRequest.
     * @deprecated Use net.VersionRequest.$Properties instead.
     */
    interface IVersionRequest extends net.VersionRequest.$Properties {
    }

    /** Represents a VersionRequest. */
    class VersionRequest {

        /**
         * Constructs a new VersionRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.VersionRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new VersionRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns VersionRequest instance
         */
        static create(properties: net.VersionRequest.$Shape): net.VersionRequest & net.VersionRequest.$Shape;
        static create(properties?: net.VersionRequest.$Properties): net.VersionRequest;

        /**
         * Encodes the specified VersionRequest message. Does not implicitly {@link net.VersionRequest.verify|verify} messages.
         * @param message VersionRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.VersionRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified VersionRequest message, length delimited. Does not implicitly {@link net.VersionRequest.verify|verify} messages.
         * @param message VersionRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.VersionRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a VersionRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.VersionRequest & net.VersionRequest.$Shape} VersionRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.VersionRequest & net.VersionRequest.$Shape;

        /**
         * Decodes a VersionRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.VersionRequest & net.VersionRequest.$Shape} VersionRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.VersionRequest & net.VersionRequest.$Shape;

        /**
         * Verifies a VersionRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a VersionRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns VersionRequest
         */
        static fromObject(object: { [k: string]: any }): net.VersionRequest;

        /**
         * Creates a plain object from a VersionRequest message. Also converts values to other types if specified.
         * @param message VersionRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.VersionRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this VersionRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for VersionRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace VersionRequest {

        /** Properties of a VersionRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a VersionRequest. */
        type $Shape = net.VersionRequest.$Properties;
    }

    /**
     * Properties of a VersionResponse.
     * @deprecated Use net.VersionResponse.$Properties instead.
     */
    interface IVersionResponse extends net.VersionResponse.$Properties {
    }

    /** Represents a VersionResponse. */
    class VersionResponse {

        /**
         * Constructs a new VersionResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.VersionResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** VersionResponse configVersion. */
        configVersion: string;

        /** VersionResponse clientVersion. */
        clientVersion: string;

        /** VersionResponse minClientVersion. */
        minClientVersion: string;

        /** VersionResponse sqlVersion. */
        sqlVersion: number;

        /**
         * Creates a new VersionResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns VersionResponse instance
         */
        static create(properties: net.VersionResponse.$Shape): net.VersionResponse & net.VersionResponse.$Shape;
        static create(properties?: net.VersionResponse.$Properties): net.VersionResponse;

        /**
         * Encodes the specified VersionResponse message. Does not implicitly {@link net.VersionResponse.verify|verify} messages.
         * @param message VersionResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.VersionResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified VersionResponse message, length delimited. Does not implicitly {@link net.VersionResponse.verify|verify} messages.
         * @param message VersionResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.VersionResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a VersionResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.VersionResponse & net.VersionResponse.$Shape} VersionResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.VersionResponse & net.VersionResponse.$Shape;

        /**
         * Decodes a VersionResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.VersionResponse & net.VersionResponse.$Shape} VersionResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.VersionResponse & net.VersionResponse.$Shape;

        /**
         * Verifies a VersionResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a VersionResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns VersionResponse
         */
        static fromObject(object: { [k: string]: any }): net.VersionResponse;

        /**
         * Creates a plain object from a VersionResponse message. Also converts values to other types if specified.
         * @param message VersionResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.VersionResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this VersionResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for VersionResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace VersionResponse {

        /** Properties of a VersionResponse. */
        interface $Properties {

            /** VersionResponse configVersion */
            configVersion?: (string|null);

            /** VersionResponse clientVersion */
            clientVersion?: (string|null);

            /** VersionResponse minClientVersion */
            minClientVersion?: (string|null);

            /** VersionResponse sqlVersion */
            sqlVersion?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a VersionResponse. */
        type $Shape = net.VersionResponse.$Properties;
    }

    /**
     * Properties of a HealthRequest.
     * @deprecated Use net.HealthRequest.$Properties instead.
     */
    interface IHealthRequest extends net.HealthRequest.$Properties {
    }

    /** Represents a HealthRequest. */
    class HealthRequest {

        /**
         * Constructs a new HealthRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.HealthRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new HealthRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns HealthRequest instance
         */
        static create(properties: net.HealthRequest.$Shape): net.HealthRequest & net.HealthRequest.$Shape;
        static create(properties?: net.HealthRequest.$Properties): net.HealthRequest;

        /**
         * Encodes the specified HealthRequest message. Does not implicitly {@link net.HealthRequest.verify|verify} messages.
         * @param message HealthRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.HealthRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified HealthRequest message, length delimited. Does not implicitly {@link net.HealthRequest.verify|verify} messages.
         * @param message HealthRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.HealthRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a HealthRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.HealthRequest & net.HealthRequest.$Shape} HealthRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.HealthRequest & net.HealthRequest.$Shape;

        /**
         * Decodes a HealthRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.HealthRequest & net.HealthRequest.$Shape} HealthRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.HealthRequest & net.HealthRequest.$Shape;

        /**
         * Verifies a HealthRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a HealthRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns HealthRequest
         */
        static fromObject(object: { [k: string]: any }): net.HealthRequest;

        /**
         * Creates a plain object from a HealthRequest message. Also converts values to other types if specified.
         * @param message HealthRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.HealthRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this HealthRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for HealthRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace HealthRequest {

        /** Properties of a HealthRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a HealthRequest. */
        type $Shape = net.HealthRequest.$Properties;
    }

    /**
     * Properties of a HealthResponse.
     * @deprecated Use net.HealthResponse.$Properties instead.
     */
    interface IHealthResponse extends net.HealthResponse.$Properties {
    }

    /** Represents a HealthResponse. */
    class HealthResponse {

        /**
         * Constructs a new HealthResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.HealthResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** HealthResponse up. */
        up: boolean;

        /**
         * Creates a new HealthResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns HealthResponse instance
         */
        static create(properties: net.HealthResponse.$Shape): net.HealthResponse & net.HealthResponse.$Shape;
        static create(properties?: net.HealthResponse.$Properties): net.HealthResponse;

        /**
         * Encodes the specified HealthResponse message. Does not implicitly {@link net.HealthResponse.verify|verify} messages.
         * @param message HealthResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.HealthResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified HealthResponse message, length delimited. Does not implicitly {@link net.HealthResponse.verify|verify} messages.
         * @param message HealthResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.HealthResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a HealthResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.HealthResponse & net.HealthResponse.$Shape} HealthResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.HealthResponse & net.HealthResponse.$Shape;

        /**
         * Decodes a HealthResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.HealthResponse & net.HealthResponse.$Shape} HealthResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.HealthResponse & net.HealthResponse.$Shape;

        /**
         * Verifies a HealthResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a HealthResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns HealthResponse
         */
        static fromObject(object: { [k: string]: any }): net.HealthResponse;

        /**
         * Creates a plain object from a HealthResponse message. Also converts values to other types if specified.
         * @param message HealthResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.HealthResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this HealthResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for HealthResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace HealthResponse {

        /** Properties of a HealthResponse. */
        interface $Properties {

            /** HealthResponse up */
            up?: (boolean|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a HealthResponse. */
        type $Shape = net.HealthResponse.$Properties;
    }

    /**
     * Properties of a PingRequest.
     * @deprecated Use net.PingRequest.$Properties instead.
     */
    interface IPingRequest extends net.PingRequest.$Properties {
    }

    /** Represents a PingRequest. */
    class PingRequest {

        /**
         * Constructs a new PingRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PingRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PingRequest echo. */
        echo: string;

        /**
         * Creates a new PingRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PingRequest instance
         */
        static create(properties: net.PingRequest.$Shape): net.PingRequest & net.PingRequest.$Shape;
        static create(properties?: net.PingRequest.$Properties): net.PingRequest;

        /**
         * Encodes the specified PingRequest message. Does not implicitly {@link net.PingRequest.verify|verify} messages.
         * @param message PingRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PingRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PingRequest message, length delimited. Does not implicitly {@link net.PingRequest.verify|verify} messages.
         * @param message PingRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PingRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PingRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PingRequest & net.PingRequest.$Shape} PingRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PingRequest & net.PingRequest.$Shape;

        /**
         * Decodes a PingRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PingRequest & net.PingRequest.$Shape} PingRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PingRequest & net.PingRequest.$Shape;

        /**
         * Verifies a PingRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PingRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PingRequest
         */
        static fromObject(object: { [k: string]: any }): net.PingRequest;

        /**
         * Creates a plain object from a PingRequest message. Also converts values to other types if specified.
         * @param message PingRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PingRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PingRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PingRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PingRequest {

        /** Properties of a PingRequest. */
        interface $Properties {

            /** PingRequest echo */
            echo?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PingRequest. */
        type $Shape = net.PingRequest.$Properties;
    }

    /**
     * Properties of a PingResponse.
     * @deprecated Use net.PingResponse.$Properties instead.
     */
    interface IPingResponse extends net.PingResponse.$Properties {
    }

    /** Represents a PingResponse. */
    class PingResponse {

        /**
         * Constructs a new PingResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PingResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PingResponse echo. */
        echo: string;

        /** PingResponse serverTimeMs. */
        serverTimeMs: (number|Long);

        /**
         * Creates a new PingResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PingResponse instance
         */
        static create(properties: net.PingResponse.$Shape): net.PingResponse & net.PingResponse.$Shape;
        static create(properties?: net.PingResponse.$Properties): net.PingResponse;

        /**
         * Encodes the specified PingResponse message. Does not implicitly {@link net.PingResponse.verify|verify} messages.
         * @param message PingResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PingResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PingResponse message, length delimited. Does not implicitly {@link net.PingResponse.verify|verify} messages.
         * @param message PingResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PingResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PingResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PingResponse & net.PingResponse.$Shape} PingResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PingResponse & net.PingResponse.$Shape;

        /**
         * Decodes a PingResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PingResponse & net.PingResponse.$Shape} PingResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PingResponse & net.PingResponse.$Shape;

        /**
         * Verifies a PingResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PingResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PingResponse
         */
        static fromObject(object: { [k: string]: any }): net.PingResponse;

        /**
         * Creates a plain object from a PingResponse message. Also converts values to other types if specified.
         * @param message PingResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PingResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PingResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PingResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PingResponse {

        /** Properties of a PingResponse. */
        interface $Properties {

            /** PingResponse echo */
            echo?: (string|null);

            /** PingResponse serverTimeMs */
            serverTimeMs?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PingResponse. */
        type $Shape = net.PingResponse.$Properties;
    }

    /**
     * Properties of a PushSessionKicked.
     * @deprecated Use net.PushSessionKicked.$Properties instead.
     */
    interface IPushSessionKicked extends net.PushSessionKicked.$Properties {
    }

    /** Represents a PushSessionKicked. */
    class PushSessionKicked {

        /**
         * Constructs a new PushSessionKicked.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PushSessionKicked.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PushSessionKicked reason. */
        reason: string;

        /**
         * Creates a new PushSessionKicked instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PushSessionKicked instance
         */
        static create(properties: net.PushSessionKicked.$Shape): net.PushSessionKicked & net.PushSessionKicked.$Shape;
        static create(properties?: net.PushSessionKicked.$Properties): net.PushSessionKicked;

        /**
         * Encodes the specified PushSessionKicked message. Does not implicitly {@link net.PushSessionKicked.verify|verify} messages.
         * @param message PushSessionKicked message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PushSessionKicked.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PushSessionKicked message, length delimited. Does not implicitly {@link net.PushSessionKicked.verify|verify} messages.
         * @param message PushSessionKicked message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PushSessionKicked.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PushSessionKicked message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PushSessionKicked & net.PushSessionKicked.$Shape} PushSessionKicked
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PushSessionKicked & net.PushSessionKicked.$Shape;

        /**
         * Decodes a PushSessionKicked message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PushSessionKicked & net.PushSessionKicked.$Shape} PushSessionKicked
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PushSessionKicked & net.PushSessionKicked.$Shape;

        /**
         * Verifies a PushSessionKicked message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PushSessionKicked message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PushSessionKicked
         */
        static fromObject(object: { [k: string]: any }): net.PushSessionKicked;

        /**
         * Creates a plain object from a PushSessionKicked message. Also converts values to other types if specified.
         * @param message PushSessionKicked
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PushSessionKicked, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PushSessionKicked to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PushSessionKicked
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PushSessionKicked {

        /** Properties of a PushSessionKicked. */
        interface $Properties {

            /** PushSessionKicked reason */
            reason?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PushSessionKicked. */
        type $Shape = net.PushSessionKicked.$Properties;
    }

    /**
     * Properties of a PushSessionExpired.
     * @deprecated Use net.PushSessionExpired.$Properties instead.
     */
    interface IPushSessionExpired extends net.PushSessionExpired.$Properties {
    }

    /** Represents a PushSessionExpired. */
    class PushSessionExpired {

        /**
         * Constructs a new PushSessionExpired.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PushSessionExpired.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PushSessionExpired reason. */
        reason: string;

        /**
         * Creates a new PushSessionExpired instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PushSessionExpired instance
         */
        static create(properties: net.PushSessionExpired.$Shape): net.PushSessionExpired & net.PushSessionExpired.$Shape;
        static create(properties?: net.PushSessionExpired.$Properties): net.PushSessionExpired;

        /**
         * Encodes the specified PushSessionExpired message. Does not implicitly {@link net.PushSessionExpired.verify|verify} messages.
         * @param message PushSessionExpired message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PushSessionExpired.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PushSessionExpired message, length delimited. Does not implicitly {@link net.PushSessionExpired.verify|verify} messages.
         * @param message PushSessionExpired message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PushSessionExpired.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PushSessionExpired message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PushSessionExpired & net.PushSessionExpired.$Shape} PushSessionExpired
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PushSessionExpired & net.PushSessionExpired.$Shape;

        /**
         * Decodes a PushSessionExpired message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PushSessionExpired & net.PushSessionExpired.$Shape} PushSessionExpired
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PushSessionExpired & net.PushSessionExpired.$Shape;

        /**
         * Verifies a PushSessionExpired message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PushSessionExpired message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PushSessionExpired
         */
        static fromObject(object: { [k: string]: any }): net.PushSessionExpired;

        /**
         * Creates a plain object from a PushSessionExpired message. Also converts values to other types if specified.
         * @param message PushSessionExpired
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PushSessionExpired, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PushSessionExpired to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PushSessionExpired
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PushSessionExpired {

        /** Properties of a PushSessionExpired. */
        interface $Properties {

            /** PushSessionExpired reason */
            reason?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PushSessionExpired. */
        type $Shape = net.PushSessionExpired.$Properties;
    }

    /**
     * Properties of a PushBalanceChanged.
     * @deprecated Use net.PushBalanceChanged.$Properties instead.
     */
    interface IPushBalanceChanged extends net.PushBalanceChanged.$Properties {
    }

    /** Represents a PushBalanceChanged. */
    class PushBalanceChanged {

        /**
         * Constructs a new PushBalanceChanged.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.PushBalanceChanged.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** PushBalanceChanged balances. */
        balances: net.BalanceItem.$Properties[];

        /**
         * Creates a new PushBalanceChanged instance using the specified properties.
         * @param [properties] Properties to set
         * @returns PushBalanceChanged instance
         */
        static create(properties: net.PushBalanceChanged.$Shape): net.PushBalanceChanged & net.PushBalanceChanged.$Shape;
        static create(properties?: net.PushBalanceChanged.$Properties): net.PushBalanceChanged;

        /**
         * Encodes the specified PushBalanceChanged message. Does not implicitly {@link net.PushBalanceChanged.verify|verify} messages.
         * @param message PushBalanceChanged message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.PushBalanceChanged.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified PushBalanceChanged message, length delimited. Does not implicitly {@link net.PushBalanceChanged.verify|verify} messages.
         * @param message PushBalanceChanged message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.PushBalanceChanged.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a PushBalanceChanged message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.PushBalanceChanged & net.PushBalanceChanged.$Shape} PushBalanceChanged
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.PushBalanceChanged & net.PushBalanceChanged.$Shape;

        /**
         * Decodes a PushBalanceChanged message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.PushBalanceChanged & net.PushBalanceChanged.$Shape} PushBalanceChanged
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.PushBalanceChanged & net.PushBalanceChanged.$Shape;

        /**
         * Verifies a PushBalanceChanged message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a PushBalanceChanged message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns PushBalanceChanged
         */
        static fromObject(object: { [k: string]: any }): net.PushBalanceChanged;

        /**
         * Creates a plain object from a PushBalanceChanged message. Also converts values to other types if specified.
         * @param message PushBalanceChanged
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.PushBalanceChanged, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this PushBalanceChanged to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for PushBalanceChanged
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace PushBalanceChanged {

        /** Properties of a PushBalanceChanged. */
        interface $Properties {

            /** PushBalanceChanged balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a PushBalanceChanged. */
        type $Shape = net.PushBalanceChanged.$Properties;
    }

    /**
     * Properties of a StageListRequest.
     * @deprecated Use net.StageListRequest.$Properties instead.
     */
    interface IStageListRequest extends net.StageListRequest.$Properties {
    }

    /** Represents a StageListRequest. */
    class StageListRequest {

        /**
         * Constructs a new StageListRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.StageListRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new StageListRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns StageListRequest instance
         */
        static create(properties: net.StageListRequest.$Shape): net.StageListRequest & net.StageListRequest.$Shape;
        static create(properties?: net.StageListRequest.$Properties): net.StageListRequest;

        /**
         * Encodes the specified StageListRequest message. Does not implicitly {@link net.StageListRequest.verify|verify} messages.
         * @param message StageListRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.StageListRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified StageListRequest message, length delimited. Does not implicitly {@link net.StageListRequest.verify|verify} messages.
         * @param message StageListRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.StageListRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a StageListRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.StageListRequest & net.StageListRequest.$Shape} StageListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.StageListRequest & net.StageListRequest.$Shape;

        /**
         * Decodes a StageListRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.StageListRequest & net.StageListRequest.$Shape} StageListRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.StageListRequest & net.StageListRequest.$Shape;

        /**
         * Verifies a StageListRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a StageListRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns StageListRequest
         */
        static fromObject(object: { [k: string]: any }): net.StageListRequest;

        /**
         * Creates a plain object from a StageListRequest message. Also converts values to other types if specified.
         * @param message StageListRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.StageListRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this StageListRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for StageListRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace StageListRequest {

        /** Properties of a StageListRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a StageListRequest. */
        type $Shape = net.StageListRequest.$Properties;
    }

    /**
     * Properties of a StageInfo.
     * @deprecated Use net.StageInfo.$Properties instead.
     */
    interface IStageInfo extends net.StageInfo.$Properties {
    }

    /** Represents a StageInfo. */
    class StageInfo {

        /**
         * Constructs a new StageInfo.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.StageInfo.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** StageInfo stageId. */
        stageId: number;

        /** StageInfo chapterId. */
        chapterId: number;

        /** StageInfo nameTerm. */
        nameTerm: number;

        /** StageInfo stamina. */
        stamina: number;

        /** StageInfo recommendPower. */
        recommendPower: (number|Long);

        /** StageInfo clearCount. */
        clearCount: number;

        /** StageInfo cleared. */
        cleared: boolean;

        /** StageInfo unlocked. */
        unlocked: boolean;

        /**
         * Creates a new StageInfo instance using the specified properties.
         * @param [properties] Properties to set
         * @returns StageInfo instance
         */
        static create(properties: net.StageInfo.$Shape): net.StageInfo & net.StageInfo.$Shape;
        static create(properties?: net.StageInfo.$Properties): net.StageInfo;

        /**
         * Encodes the specified StageInfo message. Does not implicitly {@link net.StageInfo.verify|verify} messages.
         * @param message StageInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.StageInfo.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified StageInfo message, length delimited. Does not implicitly {@link net.StageInfo.verify|verify} messages.
         * @param message StageInfo message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.StageInfo.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a StageInfo message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.StageInfo & net.StageInfo.$Shape} StageInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.StageInfo & net.StageInfo.$Shape;

        /**
         * Decodes a StageInfo message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.StageInfo & net.StageInfo.$Shape} StageInfo
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.StageInfo & net.StageInfo.$Shape;

        /**
         * Verifies a StageInfo message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a StageInfo message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns StageInfo
         */
        static fromObject(object: { [k: string]: any }): net.StageInfo;

        /**
         * Creates a plain object from a StageInfo message. Also converts values to other types if specified.
         * @param message StageInfo
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.StageInfo, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this StageInfo to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for StageInfo
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace StageInfo {

        /** Properties of a StageInfo. */
        interface $Properties {

            /** StageInfo stageId */
            stageId?: (number|null);

            /** StageInfo chapterId */
            chapterId?: (number|null);

            /** StageInfo nameTerm */
            nameTerm?: (number|null);

            /** StageInfo stamina */
            stamina?: (number|null);

            /** StageInfo recommendPower */
            recommendPower?: (number|Long|null);

            /** StageInfo clearCount */
            clearCount?: (number|null);

            /** StageInfo cleared */
            cleared?: (boolean|null);

            /** StageInfo unlocked */
            unlocked?: (boolean|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a StageInfo. */
        type $Shape = net.StageInfo.$Properties;
    }

    /**
     * Properties of a StageListResponse.
     * @deprecated Use net.StageListResponse.$Properties instead.
     */
    interface IStageListResponse extends net.StageListResponse.$Properties {
    }

    /** Represents a StageListResponse. */
    class StageListResponse {

        /**
         * Constructs a new StageListResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.StageListResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** StageListResponse stages. */
        stages: net.StageInfo.$Properties[];

        /**
         * Creates a new StageListResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns StageListResponse instance
         */
        static create(properties: net.StageListResponse.$Shape): net.StageListResponse & net.StageListResponse.$Shape;
        static create(properties?: net.StageListResponse.$Properties): net.StageListResponse;

        /**
         * Encodes the specified StageListResponse message. Does not implicitly {@link net.StageListResponse.verify|verify} messages.
         * @param message StageListResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.StageListResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified StageListResponse message, length delimited. Does not implicitly {@link net.StageListResponse.verify|verify} messages.
         * @param message StageListResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.StageListResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a StageListResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.StageListResponse & net.StageListResponse.$Shape} StageListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.StageListResponse & net.StageListResponse.$Shape;

        /**
         * Decodes a StageListResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.StageListResponse & net.StageListResponse.$Shape} StageListResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.StageListResponse & net.StageListResponse.$Shape;

        /**
         * Verifies a StageListResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a StageListResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns StageListResponse
         */
        static fromObject(object: { [k: string]: any }): net.StageListResponse;

        /**
         * Creates a plain object from a StageListResponse message. Also converts values to other types if specified.
         * @param message StageListResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.StageListResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this StageListResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for StageListResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace StageListResponse {

        /** Properties of a StageListResponse. */
        interface $Properties {

            /** StageListResponse stages */
            stages?: (net.StageInfo.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a StageListResponse. */
        type $Shape = net.StageListResponse.$Properties;
    }

    /**
     * Properties of a TaskMainRequest.
     * @deprecated Use net.TaskMainRequest.$Properties instead.
     */
    interface ITaskMainRequest extends net.TaskMainRequest.$Properties {
    }

    /** Represents a TaskMainRequest. */
    class TaskMainRequest {

        /**
         * Constructs a new TaskMainRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.TaskMainRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /**
         * Creates a new TaskMainRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TaskMainRequest instance
         */
        static create(properties: net.TaskMainRequest.$Shape): net.TaskMainRequest & net.TaskMainRequest.$Shape;
        static create(properties?: net.TaskMainRequest.$Properties): net.TaskMainRequest;

        /**
         * Encodes the specified TaskMainRequest message. Does not implicitly {@link net.TaskMainRequest.verify|verify} messages.
         * @param message TaskMainRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.TaskMainRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TaskMainRequest message, length delimited. Does not implicitly {@link net.TaskMainRequest.verify|verify} messages.
         * @param message TaskMainRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.TaskMainRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TaskMainRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.TaskMainRequest & net.TaskMainRequest.$Shape} TaskMainRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.TaskMainRequest & net.TaskMainRequest.$Shape;

        /**
         * Decodes a TaskMainRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.TaskMainRequest & net.TaskMainRequest.$Shape} TaskMainRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.TaskMainRequest & net.TaskMainRequest.$Shape;

        /**
         * Verifies a TaskMainRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TaskMainRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TaskMainRequest
         */
        static fromObject(object: { [k: string]: any }): net.TaskMainRequest;

        /**
         * Creates a plain object from a TaskMainRequest message. Also converts values to other types if specified.
         * @param message TaskMainRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.TaskMainRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TaskMainRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for TaskMainRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace TaskMainRequest {

        /** Properties of a TaskMainRequest. */
        interface $Properties {

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a TaskMainRequest. */
        type $Shape = net.TaskMainRequest.$Properties;
    }

    /**
     * Properties of a TaskMainResponse.
     * @deprecated Use net.TaskMainResponse.$Properties instead.
     */
    interface ITaskMainResponse extends net.TaskMainResponse.$Properties {
    }

    /** Represents a TaskMainResponse. */
    class TaskMainResponse {

        /**
         * Constructs a new TaskMainResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.TaskMainResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** TaskMainResponse allDone. */
        allDone: boolean;

        /** TaskMainResponse taskId. */
        taskId: number;

        /** TaskMainResponse order. */
        order: number;

        /** TaskMainResponse total. */
        total: number;

        /** TaskMainResponse descTerm. */
        descTerm: number;

        /** TaskMainResponse cond. */
        cond: string;

        /** TaskMainResponse target. */
        target: (number|Long);

        /** TaskMainResponse progress. */
        progress: (number|Long);

        /** TaskMainResponse goal. */
        goal: (number|Long);

        /** TaskMainResponse completed. */
        completed: boolean;

        /** TaskMainResponse rewards. */
        rewards: net.RewardItem.$Properties[];

        /**
         * Creates a new TaskMainResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TaskMainResponse instance
         */
        static create(properties: net.TaskMainResponse.$Shape): net.TaskMainResponse & net.TaskMainResponse.$Shape;
        static create(properties?: net.TaskMainResponse.$Properties): net.TaskMainResponse;

        /**
         * Encodes the specified TaskMainResponse message. Does not implicitly {@link net.TaskMainResponse.verify|verify} messages.
         * @param message TaskMainResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.TaskMainResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TaskMainResponse message, length delimited. Does not implicitly {@link net.TaskMainResponse.verify|verify} messages.
         * @param message TaskMainResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.TaskMainResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TaskMainResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.TaskMainResponse & net.TaskMainResponse.$Shape} TaskMainResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.TaskMainResponse & net.TaskMainResponse.$Shape;

        /**
         * Decodes a TaskMainResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.TaskMainResponse & net.TaskMainResponse.$Shape} TaskMainResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.TaskMainResponse & net.TaskMainResponse.$Shape;

        /**
         * Verifies a TaskMainResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TaskMainResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TaskMainResponse
         */
        static fromObject(object: { [k: string]: any }): net.TaskMainResponse;

        /**
         * Creates a plain object from a TaskMainResponse message. Also converts values to other types if specified.
         * @param message TaskMainResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.TaskMainResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TaskMainResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for TaskMainResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace TaskMainResponse {

        /** Properties of a TaskMainResponse. */
        interface $Properties {

            /** TaskMainResponse allDone */
            allDone?: (boolean|null);

            /** TaskMainResponse taskId */
            taskId?: (number|null);

            /** TaskMainResponse order */
            order?: (number|null);

            /** TaskMainResponse total */
            total?: (number|null);

            /** TaskMainResponse descTerm */
            descTerm?: (number|null);

            /** TaskMainResponse cond */
            cond?: (string|null);

            /** TaskMainResponse target */
            target?: (number|Long|null);

            /** TaskMainResponse progress */
            progress?: (number|Long|null);

            /** TaskMainResponse goal */
            goal?: (number|Long|null);

            /** TaskMainResponse completed */
            completed?: (boolean|null);

            /** TaskMainResponse rewards */
            rewards?: (net.RewardItem.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a TaskMainResponse. */
        type $Shape = net.TaskMainResponse.$Properties;
    }

    /**
     * Properties of a TaskClaimRequest.
     * @deprecated Use net.TaskClaimRequest.$Properties instead.
     */
    interface ITaskClaimRequest extends net.TaskClaimRequest.$Properties {
    }

    /** Represents a TaskClaimRequest. */
    class TaskClaimRequest {

        /**
         * Constructs a new TaskClaimRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.TaskClaimRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** TaskClaimRequest rid. */
        rid: string;

        /**
         * Creates a new TaskClaimRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TaskClaimRequest instance
         */
        static create(properties: net.TaskClaimRequest.$Shape): net.TaskClaimRequest & net.TaskClaimRequest.$Shape;
        static create(properties?: net.TaskClaimRequest.$Properties): net.TaskClaimRequest;

        /**
         * Encodes the specified TaskClaimRequest message. Does not implicitly {@link net.TaskClaimRequest.verify|verify} messages.
         * @param message TaskClaimRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.TaskClaimRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TaskClaimRequest message, length delimited. Does not implicitly {@link net.TaskClaimRequest.verify|verify} messages.
         * @param message TaskClaimRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.TaskClaimRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TaskClaimRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.TaskClaimRequest & net.TaskClaimRequest.$Shape} TaskClaimRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.TaskClaimRequest & net.TaskClaimRequest.$Shape;

        /**
         * Decodes a TaskClaimRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.TaskClaimRequest & net.TaskClaimRequest.$Shape} TaskClaimRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.TaskClaimRequest & net.TaskClaimRequest.$Shape;

        /**
         * Verifies a TaskClaimRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TaskClaimRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TaskClaimRequest
         */
        static fromObject(object: { [k: string]: any }): net.TaskClaimRequest;

        /**
         * Creates a plain object from a TaskClaimRequest message. Also converts values to other types if specified.
         * @param message TaskClaimRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.TaskClaimRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TaskClaimRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for TaskClaimRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace TaskClaimRequest {

        /** Properties of a TaskClaimRequest. */
        interface $Properties {

            /** TaskClaimRequest rid */
            rid?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a TaskClaimRequest. */
        type $Shape = net.TaskClaimRequest.$Properties;
    }

    /**
     * Properties of a TaskClaimResponse.
     * @deprecated Use net.TaskClaimResponse.$Properties instead.
     */
    interface ITaskClaimResponse extends net.TaskClaimResponse.$Properties {
    }

    /** Represents a TaskClaimResponse. */
    class TaskClaimResponse {

        /**
         * Constructs a new TaskClaimResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: net.TaskClaimResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** TaskClaimResponse taskId. */
        taskId: number;

        /** TaskClaimResponse rewards. */
        rewards: net.RewardItem.$Properties[];

        /** TaskClaimResponse balances. */
        balances: net.BalanceItem.$Properties[];

        /** TaskClaimResponse next. */
        next?: (net.TaskMainResponse.$Properties|null);

        /**
         * Creates a new TaskClaimResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns TaskClaimResponse instance
         */
        static create(properties: net.TaskClaimResponse.$Shape): net.TaskClaimResponse & net.TaskClaimResponse.$Shape;
        static create(properties?: net.TaskClaimResponse.$Properties): net.TaskClaimResponse;

        /**
         * Encodes the specified TaskClaimResponse message. Does not implicitly {@link net.TaskClaimResponse.verify|verify} messages.
         * @param message TaskClaimResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: net.TaskClaimResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified TaskClaimResponse message, length delimited. Does not implicitly {@link net.TaskClaimResponse.verify|verify} messages.
         * @param message TaskClaimResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: net.TaskClaimResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a TaskClaimResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {net.TaskClaimResponse & net.TaskClaimResponse.$Shape} TaskClaimResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): net.TaskClaimResponse & net.TaskClaimResponse.$Shape;

        /**
         * Decodes a TaskClaimResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {net.TaskClaimResponse & net.TaskClaimResponse.$Shape} TaskClaimResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): net.TaskClaimResponse & net.TaskClaimResponse.$Shape;

        /**
         * Verifies a TaskClaimResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a TaskClaimResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns TaskClaimResponse
         */
        static fromObject(object: { [k: string]: any }): net.TaskClaimResponse;

        /**
         * Creates a plain object from a TaskClaimResponse message. Also converts values to other types if specified.
         * @param message TaskClaimResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: net.TaskClaimResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this TaskClaimResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for TaskClaimResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace TaskClaimResponse {

        /** Properties of a TaskClaimResponse. */
        interface $Properties {

            /** TaskClaimResponse taskId */
            taskId?: (number|null);

            /** TaskClaimResponse rewards */
            rewards?: (net.RewardItem.$Properties[]|null);

            /** TaskClaimResponse balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** TaskClaimResponse next */
            next?: (net.TaskMainResponse.$Properties|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a TaskClaimResponse. */
        type $Shape = net.TaskClaimResponse.$Properties;
    }
}

/** Namespace battle. */
export namespace battle {

    /**
     * Properties of a UnitSnapshot.
     * @deprecated Use battle.UnitSnapshot.$Properties instead.
     */
    interface IUnitSnapshot extends battle.UnitSnapshot.$Properties {
    }

    /** Represents a UnitSnapshot. */
    class UnitSnapshot {

        /**
         * Constructs a new UnitSnapshot.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.UnitSnapshot.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** UnitSnapshot unitId. */
        unitId: string;

        /** UnitSnapshot side. */
        side: number;

        /** UnitSnapshot slot. */
        slot: number;

        /** UnitSnapshot cardId. */
        cardId: number;

        /** UnitSnapshot hp. */
        hp: (number|Long);

        /** UnitSnapshot maxHp. */
        maxHp: (number|Long);

        /** UnitSnapshot atk. */
        atk: (number|Long);

        /** UnitSnapshot pdef. */
        pdef: (number|Long);

        /** UnitSnapshot mdef. */
        mdef: (number|Long);

        /** UnitSnapshot spd. */
        spd: number;

        /** UnitSnapshot crit. */
        crit: number;

        /** UnitSnapshot critDmg. */
        critDmg: number;

        /** UnitSnapshot camp. */
        camp: number;

        /** UnitSnapshot unitType. */
        unitType: number;

        /** UnitSnapshot icon. */
        icon: string;

        /** UnitSnapshot skillIds. */
        skillIds: number[];

        /** UnitSnapshot shield. */
        shield: (number|Long);

        /** UnitSnapshot energy. */
        energy: number;

        /**
         * Creates a new UnitSnapshot instance using the specified properties.
         * @param [properties] Properties to set
         * @returns UnitSnapshot instance
         */
        static create(properties: battle.UnitSnapshot.$Shape): battle.UnitSnapshot & battle.UnitSnapshot.$Shape;
        static create(properties?: battle.UnitSnapshot.$Properties): battle.UnitSnapshot;

        /**
         * Encodes the specified UnitSnapshot message. Does not implicitly {@link battle.UnitSnapshot.verify|verify} messages.
         * @param message UnitSnapshot message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.UnitSnapshot.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified UnitSnapshot message, length delimited. Does not implicitly {@link battle.UnitSnapshot.verify|verify} messages.
         * @param message UnitSnapshot message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.UnitSnapshot.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a UnitSnapshot message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.UnitSnapshot & battle.UnitSnapshot.$Shape} UnitSnapshot
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.UnitSnapshot & battle.UnitSnapshot.$Shape;

        /**
         * Decodes a UnitSnapshot message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.UnitSnapshot & battle.UnitSnapshot.$Shape} UnitSnapshot
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.UnitSnapshot & battle.UnitSnapshot.$Shape;

        /**
         * Verifies a UnitSnapshot message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a UnitSnapshot message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns UnitSnapshot
         */
        static fromObject(object: { [k: string]: any }): battle.UnitSnapshot;

        /**
         * Creates a plain object from a UnitSnapshot message. Also converts values to other types if specified.
         * @param message UnitSnapshot
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.UnitSnapshot, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this UnitSnapshot to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for UnitSnapshot
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace UnitSnapshot {

        /** Properties of a UnitSnapshot. */
        interface $Properties {

            /** UnitSnapshot unitId */
            unitId?: (string|null);

            /** UnitSnapshot side */
            side?: (number|null);

            /** UnitSnapshot slot */
            slot?: (number|null);

            /** UnitSnapshot cardId */
            cardId?: (number|null);

            /** UnitSnapshot hp */
            hp?: (number|Long|null);

            /** UnitSnapshot maxHp */
            maxHp?: (number|Long|null);

            /** UnitSnapshot atk */
            atk?: (number|Long|null);

            /** UnitSnapshot pdef */
            pdef?: (number|Long|null);

            /** UnitSnapshot mdef */
            mdef?: (number|Long|null);

            /** UnitSnapshot spd */
            spd?: (number|null);

            /** UnitSnapshot crit */
            crit?: (number|null);

            /** UnitSnapshot critDmg */
            critDmg?: (number|null);

            /** UnitSnapshot camp */
            camp?: (number|null);

            /** UnitSnapshot unitType */
            unitType?: (number|null);

            /** UnitSnapshot icon */
            icon?: (string|null);

            /** UnitSnapshot skillIds */
            skillIds?: (number[]|null);

            /** UnitSnapshot shield */
            shield?: (number|Long|null);

            /** UnitSnapshot energy */
            energy?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a UnitSnapshot. */
        type $Shape = battle.UnitSnapshot.$Properties;
    }

    /**
     * Properties of a Hurt.
     * @deprecated Use battle.Hurt.$Properties instead.
     */
    interface IHurt extends battle.Hurt.$Properties {
    }

    /** Represents a Hurt. */
    class Hurt {

        /**
         * Constructs a new Hurt.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.Hurt.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** Hurt type. */
        type: number;

        /** Hurt src. */
        src: string;

        /** Hurt dst. */
        dst: string;

        /** Hurt value. */
        value: (number|Long);

        /** Hurt hp. */
        hp: (number|Long);

        /** Hurt update. */
        update: number;

        /** Hurt crit. */
        crit: number;

        /** Hurt params. */
        params: (number|Long)[];

        /**
         * Creates a new Hurt instance using the specified properties.
         * @param [properties] Properties to set
         * @returns Hurt instance
         */
        static create(properties: battle.Hurt.$Shape): battle.Hurt & battle.Hurt.$Shape;
        static create(properties?: battle.Hurt.$Properties): battle.Hurt;

        /**
         * Encodes the specified Hurt message. Does not implicitly {@link battle.Hurt.verify|verify} messages.
         * @param message Hurt message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.Hurt.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified Hurt message, length delimited. Does not implicitly {@link battle.Hurt.verify|verify} messages.
         * @param message Hurt message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.Hurt.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a Hurt message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.Hurt & battle.Hurt.$Shape} Hurt
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.Hurt & battle.Hurt.$Shape;

        /**
         * Decodes a Hurt message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.Hurt & battle.Hurt.$Shape} Hurt
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.Hurt & battle.Hurt.$Shape;

        /**
         * Verifies a Hurt message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a Hurt message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns Hurt
         */
        static fromObject(object: { [k: string]: any }): battle.Hurt;

        /**
         * Creates a plain object from a Hurt message. Also converts values to other types if specified.
         * @param message Hurt
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.Hurt, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this Hurt to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for Hurt
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace Hurt {

        /** Properties of a Hurt. */
        interface $Properties {

            /** Hurt type */
            type?: (number|null);

            /** Hurt src */
            src?: (string|null);

            /** Hurt dst */
            dst?: (string|null);

            /** Hurt value */
            value?: (number|Long|null);

            /** Hurt hp */
            hp?: (number|Long|null);

            /** Hurt update */
            update?: (number|null);

            /** Hurt crit */
            crit?: (number|null);

            /** Hurt params */
            params?: ((number|Long)[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a Hurt. */
        type $Shape = battle.Hurt.$Properties;
    }

    /**
     * Properties of a BattleLog.
     * @deprecated Use battle.BattleLog.$Properties instead.
     */
    interface IBattleLog extends battle.BattleLog.$Properties {
    }

    /** Represents a BattleLog. */
    class BattleLog {

        /**
         * Constructs a new BattleLog.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleLog.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleLog round. */
        round: number;

        /** BattleLog caster. */
        caster: string;

        /** BattleLog skillId. */
        skillId: number;

        /** BattleLog targets. */
        targets: string;

        /** BattleLog hurtList. */
        hurtList: battle.Hurt.$Properties[];

        /** BattleLog elapsedTicks. */
        elapsedTicks: (number|Long);

        /**
         * Creates a new BattleLog instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleLog instance
         */
        static create(properties: battle.BattleLog.$Shape): battle.BattleLog & battle.BattleLog.$Shape;
        static create(properties?: battle.BattleLog.$Properties): battle.BattleLog;

        /**
         * Encodes the specified BattleLog message. Does not implicitly {@link battle.BattleLog.verify|verify} messages.
         * @param message BattleLog message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleLog.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleLog message, length delimited. Does not implicitly {@link battle.BattleLog.verify|verify} messages.
         * @param message BattleLog message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleLog.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleLog message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleLog & battle.BattleLog.$Shape} BattleLog
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleLog & battle.BattleLog.$Shape;

        /**
         * Decodes a BattleLog message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleLog & battle.BattleLog.$Shape} BattleLog
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleLog & battle.BattleLog.$Shape;

        /**
         * Verifies a BattleLog message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleLog message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleLog
         */
        static fromObject(object: { [k: string]: any }): battle.BattleLog;

        /**
         * Creates a plain object from a BattleLog message. Also converts values to other types if specified.
         * @param message BattleLog
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleLog, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleLog to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleLog
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleLog {

        /** Properties of a BattleLog. */
        interface $Properties {

            /** BattleLog round */
            round?: (number|null);

            /** BattleLog caster */
            caster?: (string|null);

            /** BattleLog skillId */
            skillId?: (number|null);

            /** BattleLog targets */
            targets?: (string|null);

            /** BattleLog hurtList */
            hurtList?: (battle.Hurt.$Properties[]|null);

            /** BattleLog elapsedTicks */
            elapsedTicks?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleLog. */
        type $Shape = battle.BattleLog.$Properties;
    }

    /**
     * Properties of a BattleReport.
     * @deprecated Use battle.BattleReport.$Properties instead.
     */
    interface IBattleReport extends battle.BattleReport.$Properties {
    }

    /** Represents a BattleReport. */
    class BattleReport {

        /**
         * Constructs a new BattleReport.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleReport.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleReport battleId. */
        battleId: string;

        /** BattleReport seed. */
        seed: string;

        /** BattleReport configVersion. */
        configVersion: string;

        /** BattleReport result. */
        result: number;

        /** BattleReport maxRound. */
        maxRound: number;

        /** BattleReport elapsedTicks. */
        elapsedTicks: (number|Long);

        /** BattleReport elementList. */
        elementList: battle.UnitSnapshot.$Properties[];

        /** BattleReport logList. */
        logList: battle.BattleLog.$Properties[];

        /** BattleReport checksum. */
        checksum: string;

        /** BattleReport mode. */
        mode: number;

        /**
         * Creates a new BattleReport instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleReport instance
         */
        static create(properties: battle.BattleReport.$Shape): battle.BattleReport & battle.BattleReport.$Shape;
        static create(properties?: battle.BattleReport.$Properties): battle.BattleReport;

        /**
         * Encodes the specified BattleReport message. Does not implicitly {@link battle.BattleReport.verify|verify} messages.
         * @param message BattleReport message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleReport.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleReport message, length delimited. Does not implicitly {@link battle.BattleReport.verify|verify} messages.
         * @param message BattleReport message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleReport.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleReport message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleReport & battle.BattleReport.$Shape} BattleReport
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleReport & battle.BattleReport.$Shape;

        /**
         * Decodes a BattleReport message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleReport & battle.BattleReport.$Shape} BattleReport
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleReport & battle.BattleReport.$Shape;

        /**
         * Verifies a BattleReport message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleReport message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleReport
         */
        static fromObject(object: { [k: string]: any }): battle.BattleReport;

        /**
         * Creates a plain object from a BattleReport message. Also converts values to other types if specified.
         * @param message BattleReport
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleReport, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleReport to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleReport
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleReport {

        /** Properties of a BattleReport. */
        interface $Properties {

            /** BattleReport battleId */
            battleId?: (string|null);

            /** BattleReport seed */
            seed?: (string|null);

            /** BattleReport configVersion */
            configVersion?: (string|null);

            /** BattleReport result */
            result?: (number|null);

            /** BattleReport maxRound */
            maxRound?: (number|null);

            /** BattleReport elapsedTicks */
            elapsedTicks?: (number|Long|null);

            /** BattleReport elementList */
            elementList?: (battle.UnitSnapshot.$Properties[]|null);

            /** BattleReport logList */
            logList?: (battle.BattleLog.$Properties[]|null);

            /** BattleReport checksum */
            checksum?: (string|null);

            /** BattleReport mode */
            mode?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleReport. */
        type $Shape = battle.BattleReport.$Properties;
    }

    /**
     * Properties of a BattleChallengeRequest.
     * @deprecated Use battle.BattleChallengeRequest.$Properties instead.
     */
    interface IBattleChallengeRequest extends battle.BattleChallengeRequest.$Properties {
    }

    /** Represents a BattleChallengeRequest. */
    class BattleChallengeRequest {

        /**
         * Constructs a new BattleChallengeRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleChallengeRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleChallengeRequest stageId. */
        stageId: number;

        /** BattleChallengeRequest configVersion. */
        configVersion: string;

        /**
         * Creates a new BattleChallengeRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleChallengeRequest instance
         */
        static create(properties: battle.BattleChallengeRequest.$Shape): battle.BattleChallengeRequest & battle.BattleChallengeRequest.$Shape;
        static create(properties?: battle.BattleChallengeRequest.$Properties): battle.BattleChallengeRequest;

        /**
         * Encodes the specified BattleChallengeRequest message. Does not implicitly {@link battle.BattleChallengeRequest.verify|verify} messages.
         * @param message BattleChallengeRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleChallengeRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleChallengeRequest message, length delimited. Does not implicitly {@link battle.BattleChallengeRequest.verify|verify} messages.
         * @param message BattleChallengeRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleChallengeRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleChallengeRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleChallengeRequest & battle.BattleChallengeRequest.$Shape} BattleChallengeRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleChallengeRequest & battle.BattleChallengeRequest.$Shape;

        /**
         * Decodes a BattleChallengeRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleChallengeRequest & battle.BattleChallengeRequest.$Shape} BattleChallengeRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleChallengeRequest & battle.BattleChallengeRequest.$Shape;

        /**
         * Verifies a BattleChallengeRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleChallengeRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleChallengeRequest
         */
        static fromObject(object: { [k: string]: any }): battle.BattleChallengeRequest;

        /**
         * Creates a plain object from a BattleChallengeRequest message. Also converts values to other types if specified.
         * @param message BattleChallengeRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleChallengeRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleChallengeRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleChallengeRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleChallengeRequest {

        /** Properties of a BattleChallengeRequest. */
        interface $Properties {

            /** BattleChallengeRequest stageId */
            stageId?: (number|null);

            /** BattleChallengeRequest configVersion */
            configVersion?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleChallengeRequest. */
        type $Shape = battle.BattleChallengeRequest.$Properties;
    }

    /**
     * Properties of a BattleUnitRow.
     * @deprecated Use battle.BattleUnitRow.$Properties instead.
     */
    interface IBattleUnitRow extends battle.BattleUnitRow.$Properties {
    }

    /** Represents a BattleUnitRow. */
    class BattleUnitRow {

        /**
         * Constructs a new BattleUnitRow.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleUnitRow.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleUnitRow unitId. */
        unitId: string;

        /** BattleUnitRow cardId. */
        cardId: number;

        /** BattleUnitRow side. */
        side: number;

        /** BattleUnitRow slot. */
        slot: number;

        /** BattleUnitRow isLord. */
        isLord: boolean;

        /** BattleUnitRow hp. */
        hp: (number|Long);

        /** BattleUnitRow maxHp. */
        maxHp: (number|Long);

        /** BattleUnitRow atk. */
        atk: (number|Long);

        /** BattleUnitRow pdef. */
        pdef: (number|Long);

        /** BattleUnitRow mdef. */
        mdef: (number|Long);

        /** BattleUnitRow spd. */
        spd: number;

        /** BattleUnitRow camp. */
        camp: string;

        /** BattleUnitRow skills. */
        skills: number[];

        /** BattleUnitRow icon. */
        icon: string;

        /**
         * Creates a new BattleUnitRow instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleUnitRow instance
         */
        static create(properties: battle.BattleUnitRow.$Shape): battle.BattleUnitRow & battle.BattleUnitRow.$Shape;
        static create(properties?: battle.BattleUnitRow.$Properties): battle.BattleUnitRow;

        /**
         * Encodes the specified BattleUnitRow message. Does not implicitly {@link battle.BattleUnitRow.verify|verify} messages.
         * @param message BattleUnitRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleUnitRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleUnitRow message, length delimited. Does not implicitly {@link battle.BattleUnitRow.verify|verify} messages.
         * @param message BattleUnitRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleUnitRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleUnitRow message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleUnitRow & battle.BattleUnitRow.$Shape} BattleUnitRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleUnitRow & battle.BattleUnitRow.$Shape;

        /**
         * Decodes a BattleUnitRow message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleUnitRow & battle.BattleUnitRow.$Shape} BattleUnitRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleUnitRow & battle.BattleUnitRow.$Shape;

        /**
         * Verifies a BattleUnitRow message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleUnitRow message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleUnitRow
         */
        static fromObject(object: { [k: string]: any }): battle.BattleUnitRow;

        /**
         * Creates a plain object from a BattleUnitRow message. Also converts values to other types if specified.
         * @param message BattleUnitRow
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleUnitRow, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleUnitRow to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleUnitRow
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleUnitRow {

        /** Properties of a BattleUnitRow. */
        interface $Properties {

            /** BattleUnitRow unitId */
            unitId?: (string|null);

            /** BattleUnitRow cardId */
            cardId?: (number|null);

            /** BattleUnitRow side */
            side?: (number|null);

            /** BattleUnitRow slot */
            slot?: (number|null);

            /** BattleUnitRow isLord */
            isLord?: (boolean|null);

            /** BattleUnitRow hp */
            hp?: (number|Long|null);

            /** BattleUnitRow maxHp */
            maxHp?: (number|Long|null);

            /** BattleUnitRow atk */
            atk?: (number|Long|null);

            /** BattleUnitRow pdef */
            pdef?: (number|Long|null);

            /** BattleUnitRow mdef */
            mdef?: (number|Long|null);

            /** BattleUnitRow spd */
            spd?: (number|null);

            /** BattleUnitRow camp */
            camp?: (string|null);

            /** BattleUnitRow skills */
            skills?: (number[]|null);

            /** BattleUnitRow icon */
            icon?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleUnitRow. */
        type $Shape = battle.BattleUnitRow.$Properties;
    }

    /**
     * Properties of a BattleEventValue.
     * @deprecated Use battle.BattleEventValue.$Properties instead.
     */
    interface IBattleEventValue extends battle.BattleEventValue.$Properties {
    }

    /** Represents a BattleEventValue. */
    class BattleEventValue {

        /**
         * Constructs a new BattleEventValue.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleEventValue.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleEventValue key. */
        key: string;

        /** BattleEventValue kind. */
        kind: number;

        /** BattleEventValue num. */
        num: (number|Long);

        /** BattleEventValue value. */
        value: string;

        /** BattleEventValue nums. */
        nums: (number|Long)[];

        /**
         * Creates a new BattleEventValue instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleEventValue instance
         */
        static create(properties: battle.BattleEventValue.$Shape): battle.BattleEventValue & battle.BattleEventValue.$Shape;
        static create(properties?: battle.BattleEventValue.$Properties): battle.BattleEventValue;

        /**
         * Encodes the specified BattleEventValue message. Does not implicitly {@link battle.BattleEventValue.verify|verify} messages.
         * @param message BattleEventValue message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleEventValue.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleEventValue message, length delimited. Does not implicitly {@link battle.BattleEventValue.verify|verify} messages.
         * @param message BattleEventValue message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleEventValue.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleEventValue message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleEventValue & battle.BattleEventValue.$Shape} BattleEventValue
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleEventValue & battle.BattleEventValue.$Shape;

        /**
         * Decodes a BattleEventValue message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleEventValue & battle.BattleEventValue.$Shape} BattleEventValue
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleEventValue & battle.BattleEventValue.$Shape;

        /**
         * Verifies a BattleEventValue message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleEventValue message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleEventValue
         */
        static fromObject(object: { [k: string]: any }): battle.BattleEventValue;

        /**
         * Creates a plain object from a BattleEventValue message. Also converts values to other types if specified.
         * @param message BattleEventValue
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleEventValue, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleEventValue to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleEventValue
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleEventValue {

        /** Properties of a BattleEventValue. */
        interface $Properties {

            /** BattleEventValue key */
            key?: (string|null);

            /** BattleEventValue kind */
            kind?: (number|null);

            /** BattleEventValue num */
            num?: (number|Long|null);

            /** BattleEventValue value */
            value?: (string|null);

            /** BattleEventValue nums */
            nums?: ((number|Long)[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleEventValue. */
        type $Shape = battle.BattleEventValue.$Properties;
    }

    /**
     * Properties of a BattleEventRow.
     * @deprecated Use battle.BattleEventRow.$Properties instead.
     */
    interface IBattleEventRow extends battle.BattleEventRow.$Properties {
    }

    /** Represents a BattleEventRow. */
    class BattleEventRow {

        /**
         * Constructs a new BattleEventRow.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleEventRow.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleEventRow t. */
        t: (number|Long);

        /** BattleEventRow type. */
        type: string;

        /** BattleEventRow fields. */
        fields: battle.BattleEventValue.$Properties[];

        /**
         * Creates a new BattleEventRow instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleEventRow instance
         */
        static create(properties: battle.BattleEventRow.$Shape): battle.BattleEventRow & battle.BattleEventRow.$Shape;
        static create(properties?: battle.BattleEventRow.$Properties): battle.BattleEventRow;

        /**
         * Encodes the specified BattleEventRow message. Does not implicitly {@link battle.BattleEventRow.verify|verify} messages.
         * @param message BattleEventRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleEventRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleEventRow message, length delimited. Does not implicitly {@link battle.BattleEventRow.verify|verify} messages.
         * @param message BattleEventRow message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleEventRow.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleEventRow message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleEventRow & battle.BattleEventRow.$Shape} BattleEventRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleEventRow & battle.BattleEventRow.$Shape;

        /**
         * Decodes a BattleEventRow message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleEventRow & battle.BattleEventRow.$Shape} BattleEventRow
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleEventRow & battle.BattleEventRow.$Shape;

        /**
         * Verifies a BattleEventRow message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleEventRow message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleEventRow
         */
        static fromObject(object: { [k: string]: any }): battle.BattleEventRow;

        /**
         * Creates a plain object from a BattleEventRow message. Also converts values to other types if specified.
         * @param message BattleEventRow
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleEventRow, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleEventRow to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleEventRow
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleEventRow {

        /** Properties of a BattleEventRow. */
        interface $Properties {

            /** BattleEventRow t */
            t?: (number|Long|null);

            /** BattleEventRow type */
            type?: (string|null);

            /** BattleEventRow fields */
            fields?: (battle.BattleEventValue.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleEventRow. */
        type $Shape = battle.BattleEventRow.$Properties;
    }

    /**
     * Properties of a BattleReportV1.
     * @deprecated Use battle.BattleReportV1.$Properties instead.
     */
    interface IBattleReportV1 extends battle.BattleReportV1.$Properties {
    }

    /** Represents a BattleReportV1. */
    class BattleReportV1 {

        /**
         * Constructs a new BattleReportV1.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleReportV1.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleReportV1 battleId. */
        battleId: string;

        /** BattleReportV1 seed. */
        seed: string;

        /** BattleReportV1 configVersion. */
        configVersion: string;

        /** BattleReportV1 result. */
        result: string;

        /** BattleReportV1 rounds. */
        rounds: number;

        /** BattleReportV1 elapsedTicks. */
        elapsedTicks: (number|Long);

        /** BattleReportV1 units. */
        units: battle.BattleUnitRow.$Properties[];

        /** BattleReportV1 events. */
        events: battle.BattleEventRow.$Properties[];

        /** BattleReportV1 checksum. */
        checksum: string;

        /**
         * Creates a new BattleReportV1 instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleReportV1 instance
         */
        static create(properties: battle.BattleReportV1.$Shape): battle.BattleReportV1 & battle.BattleReportV1.$Shape;
        static create(properties?: battle.BattleReportV1.$Properties): battle.BattleReportV1;

        /**
         * Encodes the specified BattleReportV1 message. Does not implicitly {@link battle.BattleReportV1.verify|verify} messages.
         * @param message BattleReportV1 message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleReportV1.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleReportV1 message, length delimited. Does not implicitly {@link battle.BattleReportV1.verify|verify} messages.
         * @param message BattleReportV1 message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleReportV1.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleReportV1 message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleReportV1 & battle.BattleReportV1.$Shape} BattleReportV1
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleReportV1 & battle.BattleReportV1.$Shape;

        /**
         * Decodes a BattleReportV1 message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleReportV1 & battle.BattleReportV1.$Shape} BattleReportV1
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleReportV1 & battle.BattleReportV1.$Shape;

        /**
         * Verifies a BattleReportV1 message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleReportV1 message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleReportV1
         */
        static fromObject(object: { [k: string]: any }): battle.BattleReportV1;

        /**
         * Creates a plain object from a BattleReportV1 message. Also converts values to other types if specified.
         * @param message BattleReportV1
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleReportV1, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleReportV1 to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleReportV1
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleReportV1 {

        /** Properties of a BattleReportV1. */
        interface $Properties {

            /** BattleReportV1 battleId */
            battleId?: (string|null);

            /** BattleReportV1 seed */
            seed?: (string|null);

            /** BattleReportV1 configVersion */
            configVersion?: (string|null);

            /** BattleReportV1 result */
            result?: (string|null);

            /** BattleReportV1 rounds */
            rounds?: (number|null);

            /** BattleReportV1 elapsedTicks */
            elapsedTicks?: (number|Long|null);

            /** BattleReportV1 units */
            units?: (battle.BattleUnitRow.$Properties[]|null);

            /** BattleReportV1 events */
            events?: (battle.BattleEventRow.$Properties[]|null);

            /** BattleReportV1 checksum */
            checksum?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleReportV1. */
        type $Shape = battle.BattleReportV1.$Properties;
    }

    /**
     * Properties of a BattleChallengeResponse.
     * @deprecated Use battle.BattleChallengeResponse.$Properties instead.
     */
    interface IBattleChallengeResponse extends battle.BattleChallengeResponse.$Properties {
    }

    /** Represents a BattleChallengeResponse. */
    class BattleChallengeResponse {

        /**
         * Constructs a new BattleChallengeResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleChallengeResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleChallengeResponse stageId. */
        stageId: number;

        /** BattleChallengeResponse result. */
        result: string;

        /** BattleChallengeResponse firstClear. */
        firstClear: boolean;

        /** BattleChallengeResponse rewards. */
        rewards: net.RewardItem.$Properties[];

        /** BattleChallengeResponse balances. */
        balances: net.BalanceItem.$Properties[];

        /** BattleChallengeResponse playerPower. */
        playerPower: (number|Long);

        /** BattleChallengeResponse enemyPower. */
        enemyPower: (number|Long);

        /** BattleChallengeResponse hints. */
        hints: string[];

        /** BattleChallengeResponse report. */
        report?: (battle.BattleReportV1.$Properties|null);

        /**
         * Creates a new BattleChallengeResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleChallengeResponse instance
         */
        static create(properties: battle.BattleChallengeResponse.$Shape): battle.BattleChallengeResponse & battle.BattleChallengeResponse.$Shape;
        static create(properties?: battle.BattleChallengeResponse.$Properties): battle.BattleChallengeResponse;

        /**
         * Encodes the specified BattleChallengeResponse message. Does not implicitly {@link battle.BattleChallengeResponse.verify|verify} messages.
         * @param message BattleChallengeResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleChallengeResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleChallengeResponse message, length delimited. Does not implicitly {@link battle.BattleChallengeResponse.verify|verify} messages.
         * @param message BattleChallengeResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleChallengeResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleChallengeResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleChallengeResponse & battle.BattleChallengeResponse.$Shape} BattleChallengeResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleChallengeResponse & battle.BattleChallengeResponse.$Shape;

        /**
         * Decodes a BattleChallengeResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleChallengeResponse & battle.BattleChallengeResponse.$Shape} BattleChallengeResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleChallengeResponse & battle.BattleChallengeResponse.$Shape;

        /**
         * Verifies a BattleChallengeResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleChallengeResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleChallengeResponse
         */
        static fromObject(object: { [k: string]: any }): battle.BattleChallengeResponse;

        /**
         * Creates a plain object from a BattleChallengeResponse message. Also converts values to other types if specified.
         * @param message BattleChallengeResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleChallengeResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleChallengeResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleChallengeResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleChallengeResponse {

        /** Properties of a BattleChallengeResponse. */
        interface $Properties {

            /** BattleChallengeResponse stageId */
            stageId?: (number|null);

            /** BattleChallengeResponse result */
            result?: (string|null);

            /** BattleChallengeResponse firstClear */
            firstClear?: (boolean|null);

            /** BattleChallengeResponse rewards */
            rewards?: (net.RewardItem.$Properties[]|null);

            /** BattleChallengeResponse balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** BattleChallengeResponse playerPower */
            playerPower?: (number|Long|null);

            /** BattleChallengeResponse enemyPower */
            enemyPower?: (number|Long|null);

            /** BattleChallengeResponse hints */
            hints?: (string[]|null);

            /** BattleChallengeResponse report */
            report?: (battle.BattleReportV1.$Properties|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleChallengeResponse. */
        type $Shape = battle.BattleChallengeResponse.$Properties;
    }

    /**
     * Properties of a BattleSweepRequest.
     * @deprecated Use battle.BattleSweepRequest.$Properties instead.
     */
    interface IBattleSweepRequest extends battle.BattleSweepRequest.$Properties {
    }

    /** Represents a BattleSweepRequest. */
    class BattleSweepRequest {

        /**
         * Constructs a new BattleSweepRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleSweepRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleSweepRequest stageId. */
        stageId: number;

        /** BattleSweepRequest times. */
        times: number;

        /**
         * Creates a new BattleSweepRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleSweepRequest instance
         */
        static create(properties: battle.BattleSweepRequest.$Shape): battle.BattleSweepRequest & battle.BattleSweepRequest.$Shape;
        static create(properties?: battle.BattleSweepRequest.$Properties): battle.BattleSweepRequest;

        /**
         * Encodes the specified BattleSweepRequest message. Does not implicitly {@link battle.BattleSweepRequest.verify|verify} messages.
         * @param message BattleSweepRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleSweepRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleSweepRequest message, length delimited. Does not implicitly {@link battle.BattleSweepRequest.verify|verify} messages.
         * @param message BattleSweepRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleSweepRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleSweepRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleSweepRequest & battle.BattleSweepRequest.$Shape} BattleSweepRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleSweepRequest & battle.BattleSweepRequest.$Shape;

        /**
         * Decodes a BattleSweepRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleSweepRequest & battle.BattleSweepRequest.$Shape} BattleSweepRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleSweepRequest & battle.BattleSweepRequest.$Shape;

        /**
         * Verifies a BattleSweepRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleSweepRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleSweepRequest
         */
        static fromObject(object: { [k: string]: any }): battle.BattleSweepRequest;

        /**
         * Creates a plain object from a BattleSweepRequest message. Also converts values to other types if specified.
         * @param message BattleSweepRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleSweepRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleSweepRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleSweepRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleSweepRequest {

        /** Properties of a BattleSweepRequest. */
        interface $Properties {

            /** BattleSweepRequest stageId */
            stageId?: (number|null);

            /** BattleSweepRequest times */
            times?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleSweepRequest. */
        type $Shape = battle.BattleSweepRequest.$Properties;
    }

    /**
     * Properties of a BattleSweepResponse.
     * @deprecated Use battle.BattleSweepResponse.$Properties instead.
     */
    interface IBattleSweepResponse extends battle.BattleSweepResponse.$Properties {
    }

    /** Represents a BattleSweepResponse. */
    class BattleSweepResponse {

        /**
         * Constructs a new BattleSweepResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleSweepResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleSweepResponse stageId. */
        stageId: number;

        /** BattleSweepResponse times. */
        times: number;

        /** BattleSweepResponse rewards. */
        rewards: net.RewardItem.$Properties[];

        /** BattleSweepResponse balances. */
        balances: net.BalanceItem.$Properties[];

        /**
         * Creates a new BattleSweepResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleSweepResponse instance
         */
        static create(properties: battle.BattleSweepResponse.$Shape): battle.BattleSweepResponse & battle.BattleSweepResponse.$Shape;
        static create(properties?: battle.BattleSweepResponse.$Properties): battle.BattleSweepResponse;

        /**
         * Encodes the specified BattleSweepResponse message. Does not implicitly {@link battle.BattleSweepResponse.verify|verify} messages.
         * @param message BattleSweepResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleSweepResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleSweepResponse message, length delimited. Does not implicitly {@link battle.BattleSweepResponse.verify|verify} messages.
         * @param message BattleSweepResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleSweepResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleSweepResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleSweepResponse & battle.BattleSweepResponse.$Shape} BattleSweepResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleSweepResponse & battle.BattleSweepResponse.$Shape;

        /**
         * Decodes a BattleSweepResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleSweepResponse & battle.BattleSweepResponse.$Shape} BattleSweepResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleSweepResponse & battle.BattleSweepResponse.$Shape;

        /**
         * Verifies a BattleSweepResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleSweepResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleSweepResponse
         */
        static fromObject(object: { [k: string]: any }): battle.BattleSweepResponse;

        /**
         * Creates a plain object from a BattleSweepResponse message. Also converts values to other types if specified.
         * @param message BattleSweepResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleSweepResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleSweepResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleSweepResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleSweepResponse {

        /** Properties of a BattleSweepResponse. */
        interface $Properties {

            /** BattleSweepResponse stageId */
            stageId?: (number|null);

            /** BattleSweepResponse times */
            times?: (number|null);

            /** BattleSweepResponse rewards */
            rewards?: (net.RewardItem.$Properties[]|null);

            /** BattleSweepResponse balances */
            balances?: (net.BalanceItem.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleSweepResponse. */
        type $Shape = battle.BattleSweepResponse.$Properties;
    }

    /**
     * Properties of a BattleReplayRequest.
     * @deprecated Use battle.BattleReplayRequest.$Properties instead.
     */
    interface IBattleReplayRequest extends battle.BattleReplayRequest.$Properties {
    }

    /** Represents a BattleReplayRequest. */
    class BattleReplayRequest {

        /**
         * Constructs a new BattleReplayRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleReplayRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleReplayRequest battleId. */
        battleId: string;

        /**
         * Creates a new BattleReplayRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleReplayRequest instance
         */
        static create(properties: battle.BattleReplayRequest.$Shape): battle.BattleReplayRequest & battle.BattleReplayRequest.$Shape;
        static create(properties?: battle.BattleReplayRequest.$Properties): battle.BattleReplayRequest;

        /**
         * Encodes the specified BattleReplayRequest message. Does not implicitly {@link battle.BattleReplayRequest.verify|verify} messages.
         * @param message BattleReplayRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleReplayRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleReplayRequest message, length delimited. Does not implicitly {@link battle.BattleReplayRequest.verify|verify} messages.
         * @param message BattleReplayRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleReplayRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleReplayRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleReplayRequest & battle.BattleReplayRequest.$Shape} BattleReplayRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleReplayRequest & battle.BattleReplayRequest.$Shape;

        /**
         * Decodes a BattleReplayRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleReplayRequest & battle.BattleReplayRequest.$Shape} BattleReplayRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleReplayRequest & battle.BattleReplayRequest.$Shape;

        /**
         * Verifies a BattleReplayRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleReplayRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleReplayRequest
         */
        static fromObject(object: { [k: string]: any }): battle.BattleReplayRequest;

        /**
         * Creates a plain object from a BattleReplayRequest message. Also converts values to other types if specified.
         * @param message BattleReplayRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleReplayRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleReplayRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleReplayRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleReplayRequest {

        /** Properties of a BattleReplayRequest. */
        interface $Properties {

            /** BattleReplayRequest battleId */
            battleId?: (string|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleReplayRequest. */
        type $Shape = battle.BattleReplayRequest.$Properties;
    }

    /**
     * Properties of a BattleReplayResponse.
     * @deprecated Use battle.BattleReplayResponse.$Properties instead.
     */
    interface IBattleReplayResponse extends battle.BattleReplayResponse.$Properties {
    }

    /** Represents a BattleReplayResponse. */
    class BattleReplayResponse {

        /**
         * Constructs a new BattleReplayResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleReplayResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleReplayResponse report. */
        report?: (battle.BattleReportV1.$Properties|null);

        /** BattleReplayResponse found. */
        found: boolean;

        /**
         * Creates a new BattleReplayResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleReplayResponse instance
         */
        static create(properties: battle.BattleReplayResponse.$Shape): battle.BattleReplayResponse & battle.BattleReplayResponse.$Shape;
        static create(properties?: battle.BattleReplayResponse.$Properties): battle.BattleReplayResponse;

        /**
         * Encodes the specified BattleReplayResponse message. Does not implicitly {@link battle.BattleReplayResponse.verify|verify} messages.
         * @param message BattleReplayResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleReplayResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleReplayResponse message, length delimited. Does not implicitly {@link battle.BattleReplayResponse.verify|verify} messages.
         * @param message BattleReplayResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleReplayResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleReplayResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleReplayResponse & battle.BattleReplayResponse.$Shape} BattleReplayResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleReplayResponse & battle.BattleReplayResponse.$Shape;

        /**
         * Decodes a BattleReplayResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleReplayResponse & battle.BattleReplayResponse.$Shape} BattleReplayResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleReplayResponse & battle.BattleReplayResponse.$Shape;

        /**
         * Verifies a BattleReplayResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleReplayResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleReplayResponse
         */
        static fromObject(object: { [k: string]: any }): battle.BattleReplayResponse;

        /**
         * Creates a plain object from a BattleReplayResponse message. Also converts values to other types if specified.
         * @param message BattleReplayResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleReplayResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleReplayResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleReplayResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleReplayResponse {

        /** Properties of a BattleReplayResponse. */
        interface $Properties {

            /** BattleReplayResponse report */
            report?: (battle.BattleReportV1.$Properties|null);

            /** BattleReplayResponse found */
            found?: (boolean|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleReplayResponse. */
        type $Shape = battle.BattleReplayResponse.$Properties;
    }

    /**
     * Properties of a BattleRecentRequest.
     * @deprecated Use battle.BattleRecentRequest.$Properties instead.
     */
    interface IBattleRecentRequest extends battle.BattleRecentRequest.$Properties {
    }

    /** Represents a BattleRecentRequest. */
    class BattleRecentRequest {

        /**
         * Constructs a new BattleRecentRequest.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleRecentRequest.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleRecentRequest limit. */
        limit: number;

        /**
         * Creates a new BattleRecentRequest instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleRecentRequest instance
         */
        static create(properties: battle.BattleRecentRequest.$Shape): battle.BattleRecentRequest & battle.BattleRecentRequest.$Shape;
        static create(properties?: battle.BattleRecentRequest.$Properties): battle.BattleRecentRequest;

        /**
         * Encodes the specified BattleRecentRequest message. Does not implicitly {@link battle.BattleRecentRequest.verify|verify} messages.
         * @param message BattleRecentRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleRecentRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleRecentRequest message, length delimited. Does not implicitly {@link battle.BattleRecentRequest.verify|verify} messages.
         * @param message BattleRecentRequest message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleRecentRequest.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleRecentRequest message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleRecentRequest & battle.BattleRecentRequest.$Shape} BattleRecentRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleRecentRequest & battle.BattleRecentRequest.$Shape;

        /**
         * Decodes a BattleRecentRequest message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleRecentRequest & battle.BattleRecentRequest.$Shape} BattleRecentRequest
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleRecentRequest & battle.BattleRecentRequest.$Shape;

        /**
         * Verifies a BattleRecentRequest message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleRecentRequest message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleRecentRequest
         */
        static fromObject(object: { [k: string]: any }): battle.BattleRecentRequest;

        /**
         * Creates a plain object from a BattleRecentRequest message. Also converts values to other types if specified.
         * @param message BattleRecentRequest
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleRecentRequest, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleRecentRequest to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleRecentRequest
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleRecentRequest {

        /** Properties of a BattleRecentRequest. */
        interface $Properties {

            /** BattleRecentRequest limit */
            limit?: (number|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleRecentRequest. */
        type $Shape = battle.BattleRecentRequest.$Properties;
    }

    /**
     * Properties of a BattleReportMeta.
     * @deprecated Use battle.BattleReportMeta.$Properties instead.
     */
    interface IBattleReportMeta extends battle.BattleReportMeta.$Properties {
    }

    /** Represents a BattleReportMeta. */
    class BattleReportMeta {

        /**
         * Constructs a new BattleReportMeta.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleReportMeta.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleReportMeta battleId. */
        battleId: string;

        /** BattleReportMeta stageId. */
        stageId: number;

        /** BattleReportMeta battleMode. */
        battleMode: number;

        /** BattleReportMeta result. */
        result: string;

        /** BattleReportMeta createdAt. */
        createdAt: (number|Long);

        /** BattleReportMeta checksum. */
        checksum: string;

        /** BattleReportMeta seed. */
        seed: string;

        /** BattleReportMeta configVersion. */
        configVersion: string;

        /** BattleReportMeta rounds. */
        rounds: number;

        /** BattleReportMeta elapsedTicks. */
        elapsedTicks: (number|Long);

        /**
         * Creates a new BattleReportMeta instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleReportMeta instance
         */
        static create(properties: battle.BattleReportMeta.$Shape): battle.BattleReportMeta & battle.BattleReportMeta.$Shape;
        static create(properties?: battle.BattleReportMeta.$Properties): battle.BattleReportMeta;

        /**
         * Encodes the specified BattleReportMeta message. Does not implicitly {@link battle.BattleReportMeta.verify|verify} messages.
         * @param message BattleReportMeta message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleReportMeta.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleReportMeta message, length delimited. Does not implicitly {@link battle.BattleReportMeta.verify|verify} messages.
         * @param message BattleReportMeta message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleReportMeta.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleReportMeta message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleReportMeta & battle.BattleReportMeta.$Shape} BattleReportMeta
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleReportMeta & battle.BattleReportMeta.$Shape;

        /**
         * Decodes a BattleReportMeta message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleReportMeta & battle.BattleReportMeta.$Shape} BattleReportMeta
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleReportMeta & battle.BattleReportMeta.$Shape;

        /**
         * Verifies a BattleReportMeta message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleReportMeta message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleReportMeta
         */
        static fromObject(object: { [k: string]: any }): battle.BattleReportMeta;

        /**
         * Creates a plain object from a BattleReportMeta message. Also converts values to other types if specified.
         * @param message BattleReportMeta
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleReportMeta, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleReportMeta to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleReportMeta
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleReportMeta {

        /** Properties of a BattleReportMeta. */
        interface $Properties {

            /** BattleReportMeta battleId */
            battleId?: (string|null);

            /** BattleReportMeta stageId */
            stageId?: (number|null);

            /** BattleReportMeta battleMode */
            battleMode?: (number|null);

            /** BattleReportMeta result */
            result?: (string|null);

            /** BattleReportMeta createdAt */
            createdAt?: (number|Long|null);

            /** BattleReportMeta checksum */
            checksum?: (string|null);

            /** BattleReportMeta seed */
            seed?: (string|null);

            /** BattleReportMeta configVersion */
            configVersion?: (string|null);

            /** BattleReportMeta rounds */
            rounds?: (number|null);

            /** BattleReportMeta elapsedTicks */
            elapsedTicks?: (number|Long|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleReportMeta. */
        type $Shape = battle.BattleReportMeta.$Properties;
    }

    /**
     * Properties of a BattleRecentResponse.
     * @deprecated Use battle.BattleRecentResponse.$Properties instead.
     */
    interface IBattleRecentResponse extends battle.BattleRecentResponse.$Properties {
    }

    /** Represents a BattleRecentResponse. */
    class BattleRecentResponse {

        /**
         * Constructs a new BattleRecentResponse.
         * @param [properties] Properties to set
         */
        constructor(properties?: battle.BattleRecentResponse.$Properties);

        /** Unknown fields preserved while decoding when enabled */
        $unknowns?: Uint8Array[];

        /** BattleRecentResponse items. */
        items: battle.BattleReportMeta.$Properties[];

        /**
         * Creates a new BattleRecentResponse instance using the specified properties.
         * @param [properties] Properties to set
         * @returns BattleRecentResponse instance
         */
        static create(properties: battle.BattleRecentResponse.$Shape): battle.BattleRecentResponse & battle.BattleRecentResponse.$Shape;
        static create(properties?: battle.BattleRecentResponse.$Properties): battle.BattleRecentResponse;

        /**
         * Encodes the specified BattleRecentResponse message. Does not implicitly {@link battle.BattleRecentResponse.verify|verify} messages.
         * @param message BattleRecentResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encode(message: battle.BattleRecentResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Encodes the specified BattleRecentResponse message, length delimited. Does not implicitly {@link battle.BattleRecentResponse.verify|verify} messages.
         * @param message BattleRecentResponse message or plain object to encode
         * @param [writer] Writer to encode to
         * @returns Writer
         */
        static encodeDelimited(message: battle.BattleRecentResponse.$Properties, writer?: $protobuf.Writer): $protobuf.Writer;

        /**
         * Decodes a BattleRecentResponse message from the specified reader or buffer.
         * @param reader Reader or buffer to decode from
         * @param [length] Message length if known beforehand
         * @returns {battle.BattleRecentResponse & battle.BattleRecentResponse.$Shape} BattleRecentResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decode(reader: ($protobuf.Reader|Uint8Array), length?: number): battle.BattleRecentResponse & battle.BattleRecentResponse.$Shape;

        /**
         * Decodes a BattleRecentResponse message from the specified reader or buffer, length delimited.
         * @param reader Reader or buffer to decode from
         * @returns {battle.BattleRecentResponse & battle.BattleRecentResponse.$Shape} BattleRecentResponse
         * @throws {Error} If the payload is not a reader or valid buffer
         * @throws {$protobuf.util.ProtocolError} If required fields are missing
         */
        static decodeDelimited(reader: ($protobuf.Reader|Uint8Array)): battle.BattleRecentResponse & battle.BattleRecentResponse.$Shape;

        /**
         * Verifies a BattleRecentResponse message.
         * @param message Plain object to verify
         * @returns `null` if valid, otherwise the reason why it is not
         */
        static verify(message: { [k: string]: any }): (string|null);

        /**
         * Creates a BattleRecentResponse message from a plain object. Also converts values to their respective internal types.
         * @param object Plain object
         * @returns BattleRecentResponse
         */
        static fromObject(object: { [k: string]: any }): battle.BattleRecentResponse;

        /**
         * Creates a plain object from a BattleRecentResponse message. Also converts values to other types if specified.
         * @param message BattleRecentResponse
         * @param [options] Conversion options
         * @returns Plain object
         */
        static toObject(message: battle.BattleRecentResponse, options?: $protobuf.IConversionOptions): { [k: string]: any };

        /**
         * Converts this BattleRecentResponse to JSON.
         * @returns JSON object
         */
        toJSON(): { [k: string]: any };

        /**
         * Gets the type url for BattleRecentResponse
         * @param [prefix] Custom type url prefix, defaults to `"type.googleapis.com"`
         * @returns The type url
         */
        static getTypeUrl(prefix?: string): string;
    }

    namespace BattleRecentResponse {

        /** Properties of a BattleRecentResponse. */
        interface $Properties {

            /** BattleRecentResponse items */
            items?: (battle.BattleReportMeta.$Properties[]|null);

            /** Unknown fields preserved while decoding when enabled */
            $unknowns?: Uint8Array[];
        }

        /** Shape of a BattleRecentResponse. */
        type $Shape = battle.BattleRecentResponse.$Properties;
    }
}
